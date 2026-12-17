#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use rusqlite::{params, Connection, OptionalExtension};
use tauri::Manager;
use std::path::Path;
use std::io::Read;
use sha2::{Digest, Sha256};
use serde::Serialize;
const MAX_BYTES: usize = 32 * 1024 * 1024;
type R<T> = Result<T, String>;
fn err(e: impl std::fmt::Display) -> String { e.to_string() }

fn database(path: &Path) -> R<Connection> {
    let c = Connection::open(path).map_err(err)?;
    c.busy_timeout(std::time::Duration::from_secs(5)).map_err(err)?;
    c.execute_batch("CREATE TABLE IF NOT EXISTS library (id INTEGER PRIMARY KEY CHECK(id=1), payload TEXT NOT NULL, updated_at TEXT NOT NULL);").map_err(err)?;
    c.execute_batch("CREATE TABLE IF NOT EXISTS assets (
        id INTEGER PRIMARY KEY,
        module_id TEXT NOT NULL, role TEXT NOT NULL, slot TEXT NOT NULL,
        name TEXT NOT NULL, version INTEGER NOT NULL, sha256 TEXT NOT NULL,
        size INTEGER NOT NULL, active INTEGER NOT NULL CHECK(active IN (0,1)),
        data BLOB NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(module_id,slot,version)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS assets_one_active ON assets(module_id,slot) WHERE active=1;").map_err(err)?;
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
// Local catalogue preferences are independent from student/project databases.
const MAX_CATALOGUE_BYTES:usize=16*1024*1024;
fn catalogue_path(app:&tauri::AppHandle)->R<std::path::PathBuf>{Ok(app.path().app_data_dir().map_err(err)?.join("curriculum-library.json"))}
#[tauri::command]
fn load_curriculum_library(app:tauri::AppHandle)->R<Option<String>>{
 let path=catalogue_path(&app)?;
 let mut file=match std::fs::File::open(path){Ok(f)=>f,Err(e) if e.kind()==std::io::ErrorKind::NotFound=>return Ok(None),Err(e)=>return Err(err(e))};
 let mut raw=String::new();file.by_ref().take((MAX_CATALOGUE_BYTES+1) as u64).read_to_string(&mut raw).map_err(err)?;
 if raw.len()>MAX_CATALOGUE_BYTES{return Err("Biblioteca curricular demasiado grande.".into())}Ok(Some(raw))
}
fn write_curriculum_library(path:&Path,payload:&str)->R<()>{
 if payload.len()>MAX_CATALOGUE_BYTES{return Err("Biblioteca curricular demasiado grande.".into())}
 let v:serde_json::Value=serde_json::from_str(payload).map_err(err)?;
 if v["schema"]!="fp360.curriculum.library.v1"||!v["defaultId"].is_string()||!v["catalogues"].as_array().is_some_and(|a|a.len()<=40&&a.iter().all(|c|c["schema"]=="fp360.curriculum.family.v1")){return Err("Formato de biblioteca curricular no válido.".into())}
 let dir=path.parent().ok_or("Carpeta no válida.")?;std::fs::create_dir_all(dir).map_err(err)?;
 let mut tmp=tempfile::NamedTempFile::new_in(dir).map_err(err)?;
 std::io::Write::write_all(&mut tmp,payload.as_bytes()).map_err(err)?;tmp.as_file().sync_all().map_err(err)?;tmp.persist(path).map_err(err)?;Ok(())
}
#[tauri::command]
fn save_curriculum_library(app:tauri::AppHandle,payload:String)->R<()>{write_curriculum_library(&catalogue_path(&app)?,&payload)}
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
    if !matches!(name.as_str(), "FP360_biblioteca_proyectos.json" | "FP360_prompts.txt" | "FP360_correccion_editorial.txt" | "FP360_documento_editorial.json" | "FP360_auditoria_coherencia_RESERVADO.json" | "FP360-control-modulo-RESERVADO.json" | "FP360_plan_produccion_RESERVADO.json" | "FP360_consumo_API_RESERVADO.json" | "FP360_catalogos_curriculares.json" | "FP360_plantilla_curriculo.json" | "FP360_curriculo_importacion_prompt.txt" | "FP360_programacion_BORRADOR.html" | "FP360_programacion_REVISADA.html" | "FP360_auditoria_programacion_RESERVADO.json") {
        return Err("Nombre no permitido.".into());
    }
    let path = rfd::AsyncFileDialog::new().set_file_name(&name).save_file().await;
    if let Some(file)=path { std::fs::write(file.path(), content).map_err(err)?; Ok(true) } else { Ok(false) }
}
const MAX_ASSET: usize = 20 * 1024 * 1024;
const MAX_MEDIA: usize = 256 * 1024 * 1024;
const MAX_LIBRARY_ASSETS:u64=30*1024*1024*1024;
const MAX_LIBRARY_FILE:u64=32*1024*1024*1024;
const MEDIA_INLINE:usize=48*1024*1024;
fn asset_limit(role:&str)->usize{if role=="media"{MAX_MEDIA}else{MAX_ASSET}}
fn check_storage_budget(c:&Connection,additional:u64)->R<()>{
 let total:i64=c.query_row("SELECT COALESCE(SUM(size),0) FROM assets",[],|r|r.get(0)).map_err(err)?;
 if total<0||(total as u64).checked_add(additional).map_or(true,|x|x>MAX_LIBRARY_ASSETS){return Err("Capacidad de originales de 30 GiB superada. Exporta una copia antes de reorganizar la biblioteca.".into());}
 Ok(())
}
fn copy_blob_verified(c:&Connection,id:i64,size:u64,hash:&str,mut out:Option<&mut dyn std::io::Write>)->R<()>{
 let mut blob=c.blob_open(rusqlite::DatabaseName::Main,"assets","data",id,true).map_err(err)?;
 if blob.len() as u64!=size{return Err("Longitud del original incorrecta.".into());}
 let mut buffer=vec![0u8;1024*1024];let mut digest=Sha256::new();let mut remaining=size;
 while remaining>0{let n=remaining.min(buffer.len() as u64) as usize;blob.read_exact(&mut buffer[..n]).map_err(err)?;digest.update(&buffer[..n]);if let Some(w)=out.as_mut(){w.write_all(&buffer[..n]).map_err(err)?;}remaining-=n as u64;}
 if format!("{:x}",digest.finalize())!=hash{return Err("La huella SHA-256 del original no coincide.".into());}Ok(())
}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
struct StorageStatus{original_bytes:u64,media_bytes:u64,database_bytes:u64,available_bytes:u64,original_limit:u64,media_limit:usize,database_limit:u64}
#[tauri::command]
fn storage_status(app:tauri::AppHandle)->R<StorageStatus>{
 let c=connect(&app)?;let dir=app.path().app_data_dir().map_err(err)?;
 let (total,media):(i64,i64)=c.query_row("SELECT COALESCE(SUM(size),0),COALESCE(SUM(CASE WHEN role='media' THEN size ELSE 0 END),0) FROM assets",[],|r|Ok((r.get(0)?,r.get(1)?))).map_err(err)?;
 Ok(StorageStatus{original_bytes:total.max(0) as u64,media_bytes:media.max(0) as u64,database_bytes:std::fs::metadata(dir.join("fp360.sqlite3")).map_err(err)?.len(),available_bytes:fs2::available_space(&dir).map_err(err)?,original_limit:MAX_LIBRARY_ASSETS,media_limit:MAX_MEDIA,database_limit:MAX_LIBRARY_FILE})
}
#[derive(Serialize, Debug)]
struct Asset { id: i64, role: String, name: String, version: i64, sha256: String, size: i64, active: bool }
fn check_module(c: &Connection, module_id: &str) -> R<()> {
    if module_id.is_empty() || module_id.len()>128 { return Err("Identificador de módulo no válido.".into()); }
    let raw = load(c)?.ok_or("Guarda primero el módulo.")?;
    let v: serde_json::Value = serde_json::from_str(&raw).map_err(err)?;
    if v["modules"].as_array().is_some_and(|a| a.iter().any(|m| m["id"].as_str()==Some(module_id))) { Ok(()) }
    else { Err("Módulo no encontrado en la biblioteca guardada.".into()) }
}
fn asset_slot(role: &str,name: &str) -> R<String> {
    if name.is_empty() || name.len()>240 || name.contains('/') || name.contains('\\') || name.chars().any(|c|c.is_control()) {
        return Err("Nombre de archivo no válido.".into());
    }
    let ext=Path::new(name).extension().and_then(|x|x.to_str()).unwrap_or("").to_ascii_lowercase();
    let image=matches!(ext.as_str(),"png"|"jpg"|"jpeg"|"webp");
    let doc=matches!(ext.as_str(),"pdf"|"docx"|"odt"|"pptx"|"txt"|"md"|"json"|"png"|"jpg"|"jpeg"|"webp");
    match role {
        "cover"|"header"|"footer"|"teacher" => if image {Ok(role.into())} else {Err("Selecciona PNG, JPG o WEBP.".into())},
        "media" => {
            let id=name.strip_prefix("av-").and_then(|v|v.rsplit_once('.')).map(|(id,_)|id).unwrap_or("");
            if !id.is_empty()&&id.len()<=60&&id.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'-'||b==b'_')&&matches!(ext.as_str(),"mp3"|"mp4"|"m4a"|"wav")&&Path::new(name).extension().and_then(|x|x.to_str())==Some(ext.as_str()){Ok(format!("media:{}",name.to_lowercase()))}
            else{Err("Nombre o formato audiovisual no admitido.".into())}
        },
        "wide"|"guide" => if doc {Ok(role.into())} else {Err("Formato de archivo no admitido.".into())},
        "curriculum"|"program"|"template"|"other" => if doc {Ok(format!("{}:{}",role,name.to_lowercase()))} else {Err("Formato de archivo no admitido.".into())},
        _=>Err("Tipo de activo no admitido.".into())
    }
}
fn assets(c: &Connection, module_id: &str)->R<Vec<Asset>> {
    let mut stmt=c.prepare("SELECT id,role,name,version,sha256,size,active FROM assets WHERE module_id=?1 ORDER BY role,slot,version DESC").map_err(err)?;
    let rows=stmt.query_map([module_id],|r|Ok(Asset{id:r.get(0)?,role:r.get(1)?,name:r.get(2)?,version:r.get(3)?,sha256:r.get(4)?,size:r.get(5)?,active:r.get::<_,i64>(6)?==1})).map_err(err)?;
    rows.collect::<Result<Vec<_>,_>>().map_err(err)
}
fn add_original(c:&mut Connection,module_id:&str,role:&str,name:&str,data:&[u8])->R<bool>{
    let slot=asset_slot(role,name)?;
    if data.is_empty() || data.len()>MAX_ASSET {return Err("Archivo vacío o superior a 20 MiB.".into());}
    if role=="media"&&!media_signature(Path::new(name).extension().and_then(|x|x.to_str()).unwrap_or(""),data){return Err("Contenido audiovisual no válido.".into());}
    let hash=format!("{:x}",Sha256::digest(data));
    let tx=c.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate).map_err(err)?;
    let old: Option<String>=tx.query_row("SELECT sha256 FROM assets WHERE module_id=?1 AND slot=?2 AND active=1",params![module_id,slot],|r|r.get(0)).optional().map_err(err)?;
    if old.as_deref()==Some(hash.as_str()){return Ok(false);}
    check_storage_budget(&tx,data.len() as u64)?;
    let ver:i64=tx.query_row("SELECT COALESCE(MAX(version),0)+1 FROM assets WHERE module_id=?1 AND slot=?2",params![module_id,slot],|r|r.get(0)).map_err(err)?;
    tx.execute("UPDATE assets SET active=0 WHERE module_id=?1 AND slot=?2",params![module_id,slot]).map_err(err)?;
    tx.execute("INSERT INTO assets(module_id,role,slot,name,version,sha256,size,active,data) VALUES(?1,?2,?3,?4,?5,?6,?7,1,?8)",params![module_id,role,slot,name,ver,hash,data.len() as i64,data]).map_err(err)?;
    tx.commit().map_err(err)?;
    Ok(true)
}
fn change_active(c:&mut Connection,module_id:&str,asset_id:i64,active:bool)->R<()> {
    let tx=c.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate).map_err(err)?;
    let slot:String=tx.query_row("SELECT slot FROM assets WHERE module_id=?1 AND id=?2",params![module_id,asset_id],|r|r.get(0)).map_err(err)?;
    if active {tx.execute("UPDATE assets SET active=0 WHERE module_id=?1 AND slot=?2",params![module_id,slot]).map_err(err)?;}
    tx.execute("UPDATE assets SET active=?3 WHERE module_id=?1 AND id=?2",params![module_id,asset_id,if active {1} else {0}]).map_err(err)?;
    tx.commit().map_err(err)
}
#[tauri::command]
fn list_assets(app:tauri::AppHandle,module_id:String)->R<Vec<Asset>> {
    let c=connect(&app)?;check_module(&c,&module_id)?;assets(&c,&module_id)
}
#[tauri::command]
async fn import_asset(app:tauri::AppHandle,module_id:String,role:String)->R<Option<bool>>{
    if role=="media"{return Err("Importa audiovisuales desde la ficha de unidad.".into());}
    let Some(file)=rfd::AsyncFileDialog::new().add_filter("Originales y documentos",&["png","jpg","jpeg","webp","pdf","docx","odt","pptx","txt","md","json"]).pick_file().await else{return Ok(None)};
    let name=file.path().file_name().and_then(|x|x.to_str()).ok_or("Nombre no válido.")?.to_owned();
    asset_slot(&role,&name)?;
    let mut data=Vec::new();
    std::fs::File::open(file.path()).map_err(err)?.take((MAX_ASSET+1) as u64).read_to_end(&mut data).map_err(err)?;
    let mut c=connect(&app)?;check_module(&c,&module_id)?;
    add_original(&mut c,&module_id,&role,&name,&data).map(Some)
}
// Import with a unique, immutable resource prefix; never replace the active file
// of a different unit merely because both downloads are named "overview.mp4".
#[tauri::command]
async fn import_media(app:tauri::AppHandle,module_id:String,resource_id:String,video:bool)->R<Option<Asset>>{
    if resource_id.is_empty()||resource_id.len()>60||!resource_id.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'-'||b==b'_'){return Err("Identificador audiovisual inválido.".into());}
    let formats:&[&str]=if video{&["mp4"]}else{&["mp3","m4a","wav"]};
    let Some(file)=rfd::AsyncFileDialog::new().add_filter("Recurso audiovisual",formats).pick_file().await else{return Ok(None)};
    let ext=file.path().extension().and_then(|x|x.to_str()).unwrap_or("").to_ascii_lowercase();
    if !formats.contains(&ext.as_str()){return Err("Formato incompatible con el tipo de recurso.".into());}
    let name=format!("av-{}.{}",resource_id,ext);
    let mut c=connect(&app)?;check_module(&c,&module_id)?;
    let dir=app.path().app_data_dir().map_err(err)?;
    let mut input=std::fs::File::open(file.path()).map_err(err)?;
    let size=input.metadata().map_err(err)?.len();
    if size==0||size>MAX_MEDIA as u64{return Err("Archivo vacío o superior a 256 MiB.".into());}
    if fs2::available_space(&dir).map_err(err)?<size.saturating_mul(2).saturating_add(64*1024*1024){return Err("Espacio insuficiente para una importación segura.".into());}
    import_media_stream(&mut c,&module_id,&name,&ext,&mut input,size).map(Some)
}
fn import_media_stream(c:&mut Connection,module_id:&str,name:&str,ext:&str,input:&mut dyn Read,size:u64)->R<Asset>{
    use std::io::Write;
    if size==0||size>MAX_MEDIA as u64{return Err("Tamaño audiovisual no admitido.".into());}
    let slot=asset_slot("media",name)?;
    let tx=c.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate).map_err(err)?;
    check_storage_budget(&tx,size)?;
    let count:i64=tx.query_row("SELECT COUNT(*) FROM assets WHERE module_id=?1 AND slot=?2",params![module_id,slot],|r|r.get(0)).map_err(err)?;
    if count!=0{return Err("Ya existe ese identificador audiovisual.".into());}
    tx.execute("INSERT INTO assets(module_id,role,slot,name,version,sha256,size,active,data) VALUES(?1,'media',?2,?3,1,'',?4,1,?5)",params![module_id,slot,name,size as i64,rusqlite::blob::ZeroBlob(size as i32)]).map_err(err)?;
    let id=tx.last_insert_rowid();let mut digest=Sha256::new();let mut remaining=size;let mut buffer=vec![0u8;1024*1024];let mut first=true;
    {
     let mut blob=tx.blob_open(rusqlite::DatabaseName::Main,"assets","data",id,false).map_err(err)?;
     while remaining>0{let n=remaining.min(buffer.len() as u64) as usize;input.read_exact(&mut buffer[..n]).map_err(err)?;if first&&!media_signature(ext,&buffer[..n]){return Err("El contenido no coincide con un formato audiovisual admitido.".into());}first=false;digest.update(&buffer[..n]);blob.write_all(&buffer[..n]).map_err(err)?;remaining-=n as u64;}
     let mut extra=[0u8;1];if input.read(&mut extra).map_err(err)?!=0{return Err("El archivo cambió durante la importación.".into());}
    }
    let sha256=format!("{:x}",digest.finalize());
    tx.execute("UPDATE assets SET sha256=?1 WHERE id=?2",params![sha256,id]).map_err(err)?;tx.commit().map_err(err)?;
    Ok(Asset{id,role:"media".into(),name:name.into(),version:1,sha256,size:size as i64,active:true})
}
fn media_signature(ext:&str,data:&[u8])->bool{
    match ext {
        "mp4"|"m4a"=>data.len()>=12&&&data[4..8]==b"ftyp",
        "mp3"=>data.starts_with(b"ID3")||(data.len()>=2&&data[0]==0xff&&data[1]&0xe0==0xe0),
        "wav"=>data.len()>=12&&data.starts_with(b"RIFF")&&&data[8..12]==b"WAVE",
        _=>false
    }
}
#[tauri::command]
fn read_media(app:tauri::AppHandle,module_id:String,asset_id:i64,sha256:String)->R<String>{
    use base64::{Engine as _,engine::general_purpose::STANDARD};
    let c=connect(&app)?;check_module(&c,&module_id)?;
    let a=assets(&c,&module_id)?.into_iter().find(|a|a.id==asset_id&&a.role=="media"&&a.active&&a.sha256==sha256).ok_or("Original audiovisual no disponible o modificado.")?;
    if a.size>MEDIA_INLINE as i64{return Err("Archivo grande: utiliza Guardar y abrir en el reproductor del sistema.".into());}
    let (name,data)=original(&c,&module_id,a.id)?;
    let ext=Path::new(&name).extension().and_then(|x|x.to_str()).unwrap_or("");
    if data.len()>MEDIA_INLINE||!media_signature(ext,&data){return Err("Archivo audiovisual no válido.".into());}
    Ok(STANDARD.encode(data))
}
#[tauri::command]
fn set_asset_active(app:tauri::AppHandle,module_id:String,asset_id:i64,active:bool)->R<()>{
    let mut c=connect(&app)?;check_module(&c,&module_id)?;change_active(&mut c,&module_id,asset_id,active)
}
fn original(c:&Connection,module_id:&str,id:i64)->R<(String,Vec<u8>)>{
    let (name,data,hash):(String,Vec<u8>,String)=c.query_row("SELECT name,data,sha256 FROM assets WHERE module_id=?1 AND id=?2",params![module_id,id],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?))).map_err(err)?;
    if format!("{:x}",Sha256::digest(&data))!=hash {return Err("La huella del archivo no coincide.".into());}
    Ok((name,data))
}
#[tauri::command]
async fn export_asset(app:tauri::AppHandle,module_id:String,asset_id:i64)->R<bool>{
    let name:String={let c=connect(&app)?;check_module(&c,&module_id)?;c.query_row("SELECT name FROM assets WHERE module_id=?1 AND id=?2",params![module_id,asset_id],|r|r.get(0)).map_err(err)?};
    let Some(file)=rfd::AsyncFileDialog::new().set_file_name(&name).save_file().await else{return Ok(false)};
    export_asset_to(&connect(&app)?,&module_id,asset_id,file.path())?;Ok(true)
}
fn export_asset_to(c:&Connection,module_id:&str,asset_id:i64,path:&Path)->R<()>{
    check_module(c,module_id)?;
    let (size,hash):(i64,String)=c.query_row("SELECT size,sha256 FROM assets WHERE module_id=?1 AND id=?2",params![module_id,asset_id],|r|Ok((r.get(0)?,r.get(1)?))).map_err(err)?;
    if size<=0||size>MAX_MEDIA as i64{return Err("Tamaño de original inválido.".into());}
    if path.exists(){return Err("Elige un nombre nuevo: no se sobrescriben archivos.".into());}
    let parent=path.parent().ok_or("Carpeta no válida.")?;
    if fs2::available_space(parent).map_err(err)?<size as u64{return Err("Espacio insuficiente en el destino.".into());}
    let mut tmp=tempfile::NamedTempFile::new_in(parent).map_err(err)?;
    copy_blob_verified(c,asset_id,size as u64,&hash,Some(&mut tmp))?;
    tmp.as_file().sync_all().map_err(err)?;tmp.persist_noclobber(path).map_err(err)?;Ok(())
}
#[tauri::command]
async fn save_open_media(app:tauri::AppHandle,module_id:String,asset_id:i64,sha256:String)->R<bool>{
    let name:String={let c=connect(&app)?;check_module(&c,&module_id)?;c.query_row("SELECT name FROM assets WHERE module_id=?1 AND id=?2 AND role='media' AND active=1 AND sha256=?3",params![module_id,asset_id,sha256],|r|r.get(0)).map_err(err)?};
    let Some(file)=rfd::AsyncFileDialog::new().set_file_name(&name).save_file().await else{return Ok(false)};
    if file.path().extension()!=Path::new(&name).extension(){return Err("Conserva la extensión audiovisual original.".into());}
    let c=connect(&app)?;let current:i64=c.query_row("SELECT count(*) FROM assets WHERE module_id=?1 AND id=?2 AND role='media' AND active=1 AND sha256=?3",params![module_id,asset_id,sha256],|r|r.get(0)).map_err(err)?;
    if current!=1{return Err("El original audiovisual ha cambiado.".into());}
    export_asset_to(&c,&module_id,asset_id,file.path())?;
    open::that(file.path()).map_err(err)?;Ok(true)
}
#[derive(serde::Deserialize)]
struct MediaExportItem{name:String,sha256:String,size:u64}
#[tauri::command]
async fn export_media_collection(app:tauri::AppHandle,module_id:String,items:Vec<MediaExportItem>,html:String)->R<Option<String>>{
    if items.is_empty()||items.len()>40||html.len()>256*1024{return Err("Colección audiovisual inválida.".into());}
    let mut names=std::collections::HashSet::new();
    for a in &items{
      asset_slot("media",&a.name)?;
      if !a.name.starts_with("av-")||!a.name.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'-'||b==b'_'||b==b'.')||a.name.contains("..")||!names.insert(a.name.to_ascii_lowercase())||a.size==0||a.size>MAX_MEDIA as u64||a.sha256.len()!=64||!a.sha256.bytes().all(|b|b.is_ascii_hexdigit()){return Err("Original audiovisual inválido.".into());}
    }
    let Some(folder)=rfd::AsyncFileDialog::new().pick_folder().await else{return Ok(None)};
    let total=items.iter().map(|a|a.size).sum::<u64>();
    if fs2::available_space(folder.path()).map_err(err)?<total.saturating_add(html.len() as u64).saturating_add(64*1024*1024){return Err("Espacio insuficiente en el destino.".into());}
    let c=connect(&app)?;check_module(&c,&module_id)?;
    let tx=c.unchecked_transaction().map_err(err)?;
    let dir=tempfile::Builder::new().prefix("FP360_audiovisuales_").tempdir_in(folder.path()).map_err(err)?;
    for a in &items{
      let id:i64=tx.query_row("SELECT id FROM assets WHERE module_id=?1 AND role='media' AND active=1 AND name=?2 AND sha256=?3 AND size=?4",params![module_id,a.name,a.sha256,a.size as i64],|r|r.get(0)).map_err(err)?;
      export_asset_to(&tx,&module_id,id,&dir.path().join(&a.name))?;
    }
    let mut index=std::fs::File::create(dir.path().join("recursos.html")).map_err(err)?;
    std::io::Write::write_all(&mut index,html.as_bytes()).map_err(err)?;index.sync_all().map_err(err)?;drop(index);
    tx.commit().map_err(err)?;
    Ok(Some(dir.into_path().to_string_lossy().into_owned()))
}
fn backup_to(c:&Connection,path:&Path)->R<()>{
    if path.exists(){return Err("Elige un nombre de copia nuevo.".into());}
    check_storage_budget(c,0)?;
    let pages:i64=c.query_row("PRAGMA page_count",[],|r|r.get(0)).map_err(err)?;
    let free:i64=c.query_row("PRAGMA freelist_count",[],|r|r.get(0)).map_err(err)?;
    let page_size:i64=c.query_row("PRAGMA page_size",[],|r|r.get(0)).map_err(err)?;
    let estimate=((pages-free).max(0) as u64).saturating_mul(page_size.max(0) as u64);
    if fs2::available_space(path.parent().ok_or("Carpeta no válida.")?).map_err(err)?<estimate.saturating_add(64*1024*1024){return Err("Espacio insuficiente para la copia.".into());}
    let tmp=tempfile::NamedTempFile::new_in(path.parent().ok_or("Carpeta no válida.")?).map_err(err)?.into_temp_path();
    let dest=tmp.to_str().ok_or("Ruta no válida.")?;
    c.execute("VACUUM INTO ?1",[dest]).map_err(err)?;
    if std::fs::metadata(&tmp).map_err(err)?.len()>MAX_LIBRARY_FILE{return Err("Copia superior a 32 GiB.".into());}
    {let check=Connection::open(dest).map_err(err)?;let result:String=check.query_row("PRAGMA integrity_check",[],|r|r.get(0)).map_err(err)?;if result!="ok"{return Err("Copia no íntegra.".into());}}
    tmp.persist_noclobber(path).map_err(err)?;
    Ok(())
}
#[tauri::command]
async fn backup_database(app:tauri::AppHandle)->R<bool>{
    let Some(file)=rfd::AsyncFileDialog::new().set_file_name("FP360_copia_completa.sqlite3").add_filter("SQLite",&["sqlite3"]).save_file().await else{return Ok(false)};
    backup_to(&connect(&app)?,file.path())?;Ok(true)
}
#[tauri::command]
fn read_graphic(app:tauri::AppHandle,module_id:String,asset_id:i64)->R<String>{
    use base64::{Engine as _,engine::general_purpose::STANDARD};
    let c=connect(&app)?;check_module(&c,&module_id)?;
    let active:i64=c.query_row("SELECT active FROM assets WHERE module_id=?1 AND id=?2",params![module_id,asset_id],|r|r.get(0)).map_err(err)?;
    if active!=1{return Err("La versión gráfica ya no está activa.".into());}
    let (name,data)=original(&c,&module_id,asset_id)?;
    let ext=Path::new(&name).extension().and_then(|x|x.to_str()).unwrap_or("").to_ascii_lowercase();
    if !matches!(ext.as_str(),"png"|"jpg"|"jpeg"|"webp"){return Err("No es un recurso gráfico admitido.".into());}
    Ok(STANDARD.encode(data))
}
#[tauri::command]
async fn export_pdf(payload:String,draft:bool)->R<bool>{
    use base64::{Engine as _,engine::general_purpose::STANDARD};
    if payload.len()>64*1024*1024{return Err("PDF demasiado grande.".into());}
    let bytes=STANDARD.decode(payload).map_err(err)?;
    if bytes.len()>48*1024*1024||!bytes.starts_with(b"%PDF-"){return Err("PDF no válido o demasiado grande.".into());}
    let name=if draft{"FP360_borrador.pdf"}else{"FP360_documento_revision.pdf"};
    let Some(file)=rfd::AsyncFileDialog::new().set_file_name(name).add_filter("PDF",&["pdf"]).save_file().await else{return Ok(false)};
    let path=file.path();if path.exists(){return Err("Elige otro nombre: no se sobrescriben documentos.".into());}
    let mut tmp=tempfile::NamedTempFile::new_in(path.parent().ok_or("Carpeta no válida.")?).map_err(err)?;
    std::io::Write::write_all(&mut tmp,&bytes).map_err(err)?;
    tmp.as_file().sync_all().map_err(err)?;tmp.persist_noclobber(path).map_err(err)?;
    Ok(true)
}
#[tauri::command]
async fn export_docx(payload:String,draft:bool)->R<bool>{
    use base64::{Engine as _,engine::general_purpose::STANDARD};
    if payload.len()>64*1024*1024{return Err("DOCX demasiado grande.".into());}
    let bytes=STANDARD.decode(payload).map_err(err)?;
    if bytes.len()>48*1024*1024||!bytes.starts_with(b"PK\x03\x04"){return Err("DOCX no válido o demasiado grande.".into());}
    let name=if draft{"FP360_borrador.docx"}else{"FP360_documento_revision.docx"};
    let Some(file)=rfd::AsyncFileDialog::new().set_file_name(name).add_filter("Word",&["docx"]).save_file().await else{return Ok(false)};
    let path=file.path();if path.exists(){return Err("Elige otro nombre: no se sobrescriben documentos.".into());}
    let mut tmp=tempfile::NamedTempFile::new_in(path.parent().ok_or("Carpeta no válida.")?).map_err(err)?;
    std::io::Write::write_all(&mut tmp,&bytes).map_err(err)?;
    tmp.as_file().sync_all().map_err(err)?;tmp.persist_noclobber(path).map_err(err)?;
    Ok(true)
}
#[tauri::command]
async fn export_pptx(payload:String,draft:bool)->R<bool>{
    use base64::{Engine as _,engine::general_purpose::STANDARD};
    if payload.len()>64*1024*1024{return Err("PPTX demasiado grande.".into());}
    let bytes=STANDARD.decode(payload).map_err(err)?;
    if bytes.len()>48*1024*1024||!bytes.starts_with(b"PK\x03\x04"){return Err("PPTX no válido o demasiado grande.".into());}
    let name=if draft{"FP360_borrador.pptx"}else{"FP360_documento_revision.pptx"};
    let Some(file)=rfd::AsyncFileDialog::new().set_file_name(name).add_filter("PowerPoint",&["pptx"]).save_file().await else{return Ok(false)};
    let path=file.path();if path.exists(){return Err("Elige otro nombre: no se sobrescriben documentos.".into());}
    let mut tmp=tempfile::NamedTempFile::new_in(path.parent().ok_or("Carpeta no válida.")?).map_err(err)?;
    std::io::Write::write_all(&mut tmp,&bytes).map_err(err)?;
    tmp.as_file().sync_all().map_err(err)?;tmp.persist_noclobber(path).map_err(err)?;
    Ok(true)
}
#[tauri::command]
async fn export_infographics(payload:String,draft:bool)->R<bool>{
    use base64::{Engine as _,engine::general_purpose::STANDARD};
    if payload.len()>64*1024*1024{return Err("ZIP demasiado grande.".into());}
    let bytes=STANDARD.decode(payload).map_err(err)?;
    if bytes.len()>48*1024*1024||!bytes.starts_with(b"PK\x03\x04"){return Err("ZIP no válido o demasiado grande.".into());}
    let name=if draft{"FP360_infografias_borrador.zip"}else{"FP360_infografias_revision.zip"};
    let Some(file)=rfd::AsyncFileDialog::new().set_file_name(name).add_filter("Colección de infografías ZIP",&["zip"]).save_file().await else{return Ok(false)};
    let path=file.path();if path.exists(){return Err("Elige otro nombre: no se sobrescriben documentos.".into());}
    let mut tmp=tempfile::NamedTempFile::new_in(path.parent().ok_or("Carpeta no válida.")?).map_err(err)?;
    std::io::Write::write_all(&mut tmp,&bytes).map_err(err)?;
    tmp.as_file().sync_all().map_err(err)?;tmp.persist_noclobber(path).map_err(err)?;
    Ok(true)
}
#[tauri::command]
async fn export_practice(payload:String,scorm:bool,draft:bool,h5p:Option<bool>)->R<bool>{
    let h5p=h5p.unwrap_or(false);if h5p&&scorm{return Err("Selecciona un único formato.".into());}
    use base64::{Engine as _,engine::general_purpose::STANDARD};
    if payload.len()>64*1024*1024{return Err("Archivo demasiado grande.".into());}
    let bytes=STANDARD.decode(payload).map_err(err)?;
    if bytes.len()>48*1024*1024||!(if scorm||h5p{bytes.starts_with(b"PK\x03\x04")}else{bytes.starts_with(b"<!doctype html>")}){return Err("Archivo no válido o demasiado grande.".into());}
    let ext=if h5p{"h5p"}else if scorm{"zip"}else{"html"};
    let name=format!("FP360_practica_{}.{}",if draft{"borrador"}else{"revision"},ext);
    let Some(file)=rfd::AsyncFileDialog::new().set_file_name(&name).add_filter(if h5p{"H5P"}else if scorm{"SCORM 1.2"}else{"HTML"},&[ext]).save_file().await else{return Ok(false)};
    let path=file.path();if path.exists(){return Err("Elige otro nombre: no se sobrescriben documentos.".into());}
    let mut tmp=tempfile::NamedTempFile::new_in(path.parent().ok_or("Carpeta no válida.")?).map_err(err)?;
    std::io::Write::write_all(&mut tmp,&bytes).map_err(err)?;
    tmp.as_file().sync_all().map_err(err)?;tmp.persist_noclobber(path).map_err(err)?;Ok(true)
}
#[tauri::command]
async fn export_portfolio(name:String,content:String,kind:String)->R<bool>{
    if content.len()>32*1024*1024{return Err("Archivo demasiado grande.".into());}
    let ext=match (kind.as_str(),name.as_str()){
        ("html","FP360_portafolio_borrador.html"|"FP360_portafolio_revision.html") if content.starts_with("<!doctype html>")=>"html",
        ("master","FP360_maestro_RESERVADO.json")|("report","FP360_informe_RA_CE_RESERVADO.json")=>{let _:serde_json::Value=serde_json::from_str(&content).map_err(err)?;"json"},
        _=>return Err("Exportación no admitida.".into())
    };
    let Some(file)=rfd::AsyncFileDialog::new().set_file_name(&name).add_filter("FP360",&[ext]).save_file().await else{return Ok(false)};
    let path=file.path();if path.exists(){return Err("Elige otro nombre: no se sobrescriben archivos.".into());}
    let mut tmp=tempfile::NamedTempFile::new_in(path.parent().ok_or("Carpeta no válida.")?).map_err(err)?;
    std::io::Write::write_all(&mut tmp,content.as_bytes()).map_err(err)?;
    tmp.as_file().sync_all().map_err(err)?;tmp.persist_noclobber(path).map_err(err)?;Ok(true)
}
#[tauri::command]
async fn export_exam(name:String,content:String,kind:String)->R<bool>{
    if content.len()>32*1024*1024{return Err("Archivo demasiado grande.".into());}
    let ext=match kind.as_str(){
        "html" if name.starts_with("FP360_examen_exam-")&&name.ends_with(".html")&&name.len()<=120&&name.chars().all(|c|c.is_ascii_alphanumeric()||matches!(c,'_'|'-'|'.'))&&content.starts_with("<!doctype html>")=>"html",
        "master" if name=="FP360_banco_RESERVADO.json"=>{let _:serde_json::Value=serde_json::from_str(&content).map_err(err)?;"json"},
        "report" if name=="FP360_examen_informe_RESERVADO.json"=>{let _:serde_json::Value=serde_json::from_str(&content).map_err(err)?;"json"},
        "moodle" if name=="FP360_banco_MOODLE_RESERVADO.xml"&&content.starts_with("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<quiz>")&&content.ends_with("</quiz>\n")=>"xml",
        "moodle-report" if name=="FP360_MOODLE_compatibilidad_RESERVADO.json"=>{let _:serde_json::Value=serde_json::from_str(&content).map_err(err)?;"json"},
        _=>return Err("Exportación no admitida.".into())
    };
    let Some(file)=rfd::AsyncFileDialog::new().set_file_name(&name).add_filter("FP360",&[ext]).save_file().await else{return Ok(false)};
    let path=file.path();if path.exists(){return Err("Elige otro nombre: no se sobrescriben archivos.".into());}
    let mut tmp=tempfile::NamedTempFile::new_in(path.parent().ok_or("Carpeta no válida.")?).map_err(err)?;
    std::io::Write::write_all(&mut tmp,content.as_bytes()).map_err(err)?;
    tmp.as_file().sync_all().map_err(err)?;tmp.persist_noclobber(path).map_err(err)?;Ok(true)
}
#[tauri::command]
async fn export_gradebook(name:String,content:String)->R<bool>{
    if content.len()>32*1024*1024{return Err("Archivo demasiado grande.".into());}
    let ext=match name.as_str(){
        "FP360_calificaciones_RESERVADO.csv"=>"csv",
        "FP360_registro_evaluacion_RESERVADO.json"=>{let _:serde_json::Value=serde_json::from_str(&content).map_err(err)?;"json"},
        _=>return Err("Exportación no admitida.".into())
    };
    let Some(file)=rfd::AsyncFileDialog::new().set_file_name(&name).add_filter("FP360",&[ext]).save_file().await else{return Ok(false)};
    let path=file.path();if path.exists(){return Err("Elige otro nombre: no se sobrescriben archivos.".into());}
    let mut tmp=tempfile::NamedTempFile::new_in(path.parent().ok_or("Carpeta no válida.")?).map_err(err)?;
    std::io::Write::write_all(&mut tmp,content.as_bytes()).map_err(err)?;
    tmp.as_file().sync_all().map_err(err)?;tmp.persist_noclobber(path).map_err(err)?;Ok(true)
}
#[tauri::command]
async fn export_production(payload:String,audience:String)->R<bool>{
    use base64::{Engine as _,engine::general_purpose::STANDARD};
    let name=match audience.as_str(){"alumnado"=>"FP360_unidad_ALUMNADO.zip","profesorado"=>"FP360_unidad_PROFESORADO_RESERVADO.zip","modulo-alumnado"=>"FP360_modulo_ALUMNADO.zip","modulo-profesorado"=>"FP360_modulo_PROFESORADO_RESERVADO.zip","modulo-borrador"=>"FP360_modulo_COMPLETO_BORRADOR_RESERVADO.zip","examenes-grupo"=>"FP360_examenes_GRUPO_RESERVADO.zip","programacion-revisada"=>"FP360_programacion_REVISADA_RESERVADO.zip",_=>return Err("Destinatario no válido.".into())};
    if payload.len()>64*1024*1024{return Err("Archivo demasiado grande.".into());}
    let bytes=STANDARD.decode(payload).map_err(err)?;
    if bytes.len()>48*1024*1024||!bytes.starts_with(b"PK\x03\x04"){return Err("ZIP no válido o demasiado grande.".into());}
    let Some(file)=rfd::AsyncFileDialog::new().set_file_name(name).add_filter("ZIP",&["zip"]).save_file().await else{return Ok(false)};
    let path=file.path();if path.exists(){return Err("Elige otro nombre: no se sobrescriben archivos.".into());}
    let mut tmp=tempfile::NamedTempFile::new_in(path.parent().ok_or("Carpeta no válida.")?).map_err(err)?;
    std::io::Write::write_all(&mut tmp,&bytes).map_err(err)?;
    tmp.as_file().sync_all().map_err(err)?;tmp.persist_noclobber(path).map_err(err)?;Ok(true)
}
// Deliberately unavailable during ordinary use. This only acknowledges a
// synthetic, hosted-CI fixture, and writes a report to a fixed runner path.
struct NativeSmoke(bool);
fn ci_smoke_enabled()->bool{
    std::env::var("GITHUB_ACTIONS").as_deref()==Ok("true")
        && std::env::var("RUNNER_ENVIRONMENT").as_deref()==Ok("github-hosted")
        && std::env::args().skip(1).any(|s|s=="--fp360-native-smoke")
}
#[tauri::command]
fn native_smoke_enabled(state:tauri::State<'_,NativeSmoke>)->bool{state.0}
#[tauri::command]
fn native_smoke_finish(app:tauri::AppHandle,state:tauri::State<'_,NativeSmoke>,ok:bool,detail:String)->R<()>{
    if !state.0||!ci_smoke_enabled(){return Err("Modo de auditoría no habilitado.".into())}
    let root=std::env::var_os("RUNNER_TEMP").ok_or("RUNNER_TEMP no disponible.")?;
    let target=std::path::PathBuf::from(root).join("fp360-install-smoke").join("native.json");
    if target.exists(){return Err("Informe ya existente.".into())}
    let verify=||->R<()>{
        if !ok{return Err(detail.chars().take(500).collect())}
        let c=connect(&app)?;
        let raw=load(&c)?.ok_or("Biblioteca ausente.")?;
        let v:serde_json::Value=serde_json::from_str(&raw).map_err(err)?;
        let modules=v["modules"].as_array().ok_or("Módulos inválidos.")?;
        if modules.len()!=1||modules[0]["id"]!="fixture-m"||modules[0]["module"]!="FICTICIO"||
           modules[0]["units"].as_array().map(|a|a.len())!=Some(1)||
           modules[0]["units"][0]["id"]!="fixture-u"||modules[0]["units"][0]["contents"]!="FP360_SMOKE_PERSISTED"{
            return Err("No se conservó ni guardó la biblioteca sintética.".into())
        }
        let a=assets(&c,"fixture-m")?;
        if a.len()!=1||a[0].name!="fixture.txt"||!a[0].active||original(&c,"fixture-m",a[0].id)?.1!=b"synthetic asset"{
            return Err("El original sintético no coincide.".into())
        }
        let check:String=c.query_row("PRAGMA integrity_check",[],|r|r.get(0)).map_err(err)?;
        if check!="ok"{return Err("SQLite no íntegra.".into())}
        Ok(())
    };
    let result=verify();
    let report=serde_json::json!({"status":if result.is_ok(){"PASS"}else{"FAIL"},"version":env!("CARGO_PKG_VERSION"),"checks":["WebView2","Navegación","IPC","SQLite","Original sintético"],"error":result.as_ref().err()});
    use std::io::Write;
    let mut f=std::fs::OpenOptions::new().write(true).create_new(true).open(target).map_err(err)?;
    f.write_all(report.to_string().as_bytes()).map_err(err)?;f.sync_all().map_err(err)?;
    app.exit(if result.is_ok(){0}else{1});
    Ok(())
}

mod api;
mod credentials;
mod backup;
mod encrypted;
mod legal;
mod restore;
fn main() {
    tauri::Builder::default()
        .manage(restore::RestoreState::default())
        .manage(backup::BackupLock::default())
        .manage(NativeSmoke(ci_smoke_enabled()))
        .setup(|app| {
            let dir=app.path().app_data_dir()?;std::fs::create_dir_all(&dir)?;
            let lock=std::fs::OpenOptions::new().create(true).read(true).write(true).truncate(false).open(dir.join("fp360.instance.lock"))?;
            fs2::FileExt::try_lock_exclusive(&lock).map_err(|_|std::io::Error::new(std::io::ErrorKind::AlreadyExists,"Motor Editorial FP360 ya está abierto. Cierra la otra instancia."))?;
            app.manage(lock);Ok(())
        })
        .invoke_handler(tauri::generate_handler![load_library,save_library,load_curriculum_library,save_curriculum_library,copy_text,open_provider,export_text,list_assets,import_asset,import_media,read_media,save_open_media,storage_status,export_media_collection,set_asset_active,export_asset,backup_database,read_graphic,export_pdf,export_docx,export_pptx,export_infographics,export_practice,export_portfolio,export_exam,export_gradebook,export_production,api::api_generate,credentials::credential_status,credentials::credential_save,credentials::credential_delete,restore::inspect_restore,restore::apply_restore,restore::cancel_restore,restore::export_module,restore::apply_merge,restore::create_edition,restore::apply_edition_update,backup::auto_backup_status,backup::auto_backup_settings,backup::auto_backup_tick,encrypted::export_encrypted,legal::fetch_legal_source,native_smoke_enabled,native_smoke_finish])
        .run(tauri::generate_context!())
        .expect("Error al iniciar Motor Editorial FP360");
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn curriculum_library_atomic_storage(){
        let d=tempfile::tempdir().unwrap();let p=d.path().join("curriculum-library.json");
        let raw=r#"{"schema":"fp360.curriculum.library.v1","defaultId":"adg","catalogues":[]}"#;
        write_curriculum_library(&p,raw).unwrap();
        assert_eq!(std::fs::read_to_string(&p).unwrap(),raw);
        assert!(write_curriculum_library(&p,"{}").is_err());
        assert_eq!(std::fs::read_to_string(&p).unwrap(),raw);
    }
    #[test] fn sqlite_roundtrip_and_reject_invalid() {
        let c=database(Path::new(":memory:")).unwrap();
        assert_eq!(load(&c).unwrap(),None);
        let x=r#"{"version":1,"modules":[{"units":[{}]}]}"#;
        store(&c,x).unwrap();
        assert_eq!(load(&c).unwrap().as_deref(),Some(x));
        assert!(store(&c,"{}").is_err());
        assert_eq!(load(&c).unwrap().as_deref(),Some(x));
    }
    #[test] fn original_versions_and_isolation(){
        let mut c=database(Path::new(":memory:")).unwrap();
        assert!(add_original(&mut c,"a","cover","cover.png",b"one").unwrap());
        assert!(!add_original(&mut c,"a","cover","cover.png",b"one").unwrap());
        assert!(add_original(&mut c,"a","cover","new.png",b"two").unwrap());
        assert!(add_original(&mut c,"b","cover","cover.png",b"three").unwrap());
        let a=assets(&c,"a").unwrap();assert_eq!(a.len(),2);assert!(a[0].active);assert!(!a[1].active);
        assert!(original(&c,"b",a[1].id).is_err());
        assert_eq!(original(&c,"a",a[1].id).unwrap().1,b"one");
        change_active(&mut c,"a",a[1].id,true).unwrap();
        let a=assets(&c,"a").unwrap();assert!(!a[0].active);assert!(a[1].active);
        assert_eq!(assets(&c,"b").unwrap().len(),1);
        assert!(add_original(&mut c,"a","cover","x.exe",b"bad").is_err());
    }
    #[test] fn audiovisual_stream_crosses_old_limit_and_preserves_hash(){
        let mut c=database(Path::new(":memory:")).unwrap();
        store(&c,r#"{"version":1,"modules":[{"id":"a","units":[{}]}]}"#).unwrap();
        let size=21*1024*1024+3;let mut data=vec![0u8;size];data[..3].copy_from_slice(b"ID3");
        let a=import_media_stream(&mut c,"a","av-audio1.mp3","mp3",&mut std::io::Cursor::new(&data),size as u64).unwrap();
        assert_eq!(a.size,size as i64);assert_eq!(a.sha256,format!("{:x}",Sha256::digest(&data)));
        assert!(import_media_stream(&mut c,"a","av-audio1.mp3","mp3",&mut std::io::Cursor::new(&data),size as u64).is_err());
        let d=tempfile::tempdir().unwrap();let target=d.path().join("audio.mp3");
        export_asset_to(&c,"a",a.id,&target).unwrap();assert_eq!(std::fs::read(&target).unwrap(),data);
        assert!(export_asset_to(&c,"a",a.id,&target).is_err());
        assert!(import_media_stream(&mut c,"a","av-bad.mp3","mp3",&mut std::io::Cursor::new(b"bad"),3).is_err());
        assert_eq!(assets(&c,"a").unwrap().len(),1);
        assert!(import_media_stream(&mut c,"a","av-long.mp3","mp3",&mut std::io::Cursor::new(b"ID3"),MAX_MEDIA as u64+1).is_err());
    }
    #[test] fn backup_includes_binary_and_config(){
        let mut c=database(Path::new(":memory:")).unwrap();
        store(&c,r#"{"version":1,"modules":[{"id":"a","units":[{}]}]}"#).unwrap();
        check_module(&c,"a").unwrap();assert!(check_module(&c,"b").is_err());
        add_original(&mut c,"a","cover","cover.png",b"original").unwrap();
        let dir=tempfile::tempdir().unwrap();let path=dir.path().join("backup.sqlite3");
        backup_to(&c,&path).unwrap();assert!(backup_to(&c,&path).is_err());
        let copy=database(&path).unwrap();assert_eq!(load(&copy).unwrap(),load(&c).unwrap());
        let a=assets(&copy,"a").unwrap();assert_eq!(original(&copy,"a",a[0].id).unwrap().1,b"original");
    }
    #[test] fn only_allowed_provider_urls() {
        assert_eq!(provider_url("Gemini").unwrap(),"https://gemini.google.com/");
        assert!(provider_url("file:///C:/").is_err());
    }
}
