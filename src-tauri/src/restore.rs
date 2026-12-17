use super::{database,validate,asset_slot,asset_limit,copy_blob_verified,err,R,MAX_LIBRARY_FILE,MAX_LIBRARY_ASSETS,MAX_BYTES};
use rusqlite::{Connection,OpenFlags,params,OptionalExtension,TransactionBehavior};
use serde::Serialize;
use sha2::{Digest,Sha256};
use std::{path::{Path,PathBuf},sync::Mutex,collections::HashSet};
use tauri::Manager;
const MAX_DB:u64=MAX_LIBRARY_FILE;
#[derive(Clone,Serialize,Debug)]
#[serde(rename_all="camelCase")]
pub struct Preview{
 token:String,payload:Option<String>,modules:usize,units:usize,materials:usize,grade_records:usize,assets:usize,orphan_assets:usize,asset_bytes:u64
}
struct Stage{path:tempfile::TempPath,preview:Preview}
#[derive(Default)]
pub struct RestoreState(Mutex<Option<Stage>>);
fn source(path:&Path)->R<Connection>{
 if std::fs::metadata(path).map_err(err)?.len()>MAX_DB{return Err("Copia superior a 32 GiB.".into())}
 let c=Connection::open_with_flags(path,OpenFlags::SQLITE_OPEN_READ_ONLY|OpenFlags::SQLITE_OPEN_NO_MUTEX).map_err(err)?;
 c.busy_timeout(std::time::Duration::from_secs(5)).map_err(err)?;
 c.execute_batch("PRAGMA trusted_schema=OFF; PRAGMA query_only=ON;").map_err(err)?;
 Ok(c)
}
fn verify_schema(c:&Connection)->R<()>{
 let version:i64=c.query_row("PRAGMA user_version",[],|r|r.get(0)).map_err(err)?;
 let application:i64=c.query_row("PRAGMA application_id",[],|r|r.get(0)).map_err(err)?;
 if version!=0||application!=0{return Err("Versión de esquema no admitida.".into())}
 let mut s=c.prepare("SELECT name,type FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY name").map_err(err)?;
 let actual=s.query_map([],|r|Ok((r.get::<_,String>(0)?,r.get::<_,String>(1)?))).map_err(err)?.collect::<Result<Vec<_>,_>>().map_err(err)?;
 let expected=vec![("assets".to_owned(),"table".to_owned()),("assets_one_active".to_owned(),"index".to_owned()),("library".to_owned(),"table".to_owned())];
 if actual!=expected{return Err("La estructura SQLite no corresponde a una copia FP360 compatible.".into())}
 let check:String=c.query_row("PRAGMA integrity_check",[],|r|r.get(0)).map_err(err)?;
 if check!="ok"{return Err("La copia SQLite no es íntegra.".into())}Ok(())
}
// Copies data through bound parameters into the application's own schema, never attaches
// the supplied database or executes its SQL. Caller holds a stable source transaction.
fn transfer(c:&Connection,dest:Option<&Connection>,required:bool)->R<Preview>{
 verify_schema(c)?;
 let count:i64=c.query_row("SELECT count(*) FROM library",[],|r|r.get(0)).map_err(err)?;
 if count>1{return Err("Biblioteca con varias filas.".into())}
 let row:Option<(i64,String,String)>=c.query_row("SELECT id,payload,updated_at FROM library WHERE length(CAST(payload AS BLOB))<=?1",[MAX_BYTES as i64],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?))).optional().map_err(err)?;
 if count==1&&row.is_none(){return Err("Biblioteca demasiado grande.".into())}
 if required&&row.is_none(){return Err("La copia no contiene proyectos.".into())}
 let mut p=Preview{token:String::new(),payload:None,modules:0,units:0,materials:0,grade_records:0,assets:0,orphan_assets:0,asset_bytes:0};
 let mut ids=HashSet::new();let mut all=HashSet::new();
 if let Some((id,raw,updated))=row{
  if id!=1{return Err("Identificador de biblioteca inválido.".into())}
  validate(&raw)?;
  let json:serde_json::Value=serde_json::from_str(&raw).map_err(err)?;
  for m in json["modules"].as_array().ok_or("Módulos inválidos.")?{
   let id=m["id"].as_str().filter(|x|!x.is_empty()&&x.len()<=128).ok_or("Módulo sin identificador.")?;
   if !all.insert(id.to_owned()){return Err("Identificador duplicado.".into())}
   ids.insert(id.to_owned());p.modules+=1;
   p.grade_records+=m["gradeBook"]["records"].as_array().map_or(0,|x|x.len());
   for u in m["units"].as_array().ok_or("Unidades inválidas.")?{
    let id=u["id"].as_str().filter(|x|!x.is_empty()&&x.len()<=128).ok_or("Unidad sin identificador.")?;
    if !all.insert(id.to_owned()){return Err("Identificador duplicado.".into())}p.units+=1;
    for k in ["editorialDocs","practiceDocs","portfolioDocs","examDocs"]{p.materials+=u[k].as_array().map_or(0,|x|x.len())}
   }
  }
  if let Some(d)=dest{d.execute("INSERT INTO library(id,payload,updated_at) VALUES(1,?1,?2)",params![raw,updated]).map_err(err)?;}
  p.payload=Some(raw);
 }
 let mut active=HashSet::new();let mut versions=HashSet::new();
 let mut st=c.prepare("SELECT id,module_id,role,slot,name,version,sha256,size,active,length(data),created_at FROM assets ORDER BY id").map_err(err)?;
 let mut rows=st.query([]).map_err(err)?;
 while let Some(r)=rows.next().map_err(err)?{
  let id:i64=r.get(0).map_err(err)?;let module:String=r.get(1).map_err(err)?;let role:String=r.get(2).map_err(err)?;let slot:String=r.get(3).map_err(err)?;let name:String=r.get(4).map_err(err)?;
  let ver:i64=r.get(5).map_err(err)?;let hash:String=r.get(6).map_err(err)?;let size:i64=r.get(7).map_err(err)?;let enabled:i64=r.get(8).map_err(err)?;let length:i64=r.get(9).map_err(err)?;
  if id<=0||module.is_empty()||module.len()>128||ver<1||asset_slot(&role,&name)?!=slot||!matches!(enabled,0|1)||size<=0||size>asset_limit(&role) as i64||size!=length{return Err("Metadatos de original incompatibles.".into())}
  if !versions.insert((module.clone(),slot.clone(),ver))||(enabled==1&&!active.insert((module.clone(),slot.clone()))){return Err("Versiones de originales duplicadas.".into())}
  p.assets+=1;p.asset_bytes+=size as u64;
  if p.assets>50000||p.asset_bytes>MAX_LIBRARY_ASSETS{return Err("Límite de originales excedido.".into())}
  let created:String=r.get(10).map_err(err)?;
  if !ids.contains(&module){p.orphan_assets+=1}
  if let Some(d)=dest{
   d.execute("INSERT INTO assets(id,module_id,role,slot,name,version,sha256,size,active,data,created_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)",params![id,module,role,slot,name,ver,hash,size,enabled,rusqlite::blob::ZeroBlob(size as i32),created]).map_err(err)?;
   let mut target=d.blob_open(rusqlite::DatabaseName::Main,"assets","data",id,false).map_err(err)?;
   copy_blob_verified(c,id,size as u64,&hash,Some(&mut target))?;
  }else{copy_blob_verified(c,id,size as u64,&hash,None)?;}
 }
 Ok(p)
}
fn copy_row_blob(source:&Connection,dest:&Connection,r:&rusqlite::Row<'_>,preserve_id:bool)->R<()>{
 let old_id:i64=r.get(0).map_err(err)?;let module:String=r.get(1).map_err(err)?;let role:String=r.get(2).map_err(err)?;let slot:String=r.get(3).map_err(err)?;let name:String=r.get(4).map_err(err)?;let ver:i64=r.get(5).map_err(err)?;let hash:String=r.get(6).map_err(err)?;let size:i64=r.get(7).map_err(err)?;let active:i64=r.get(8).map_err(err)?;let created:String=r.get(9).map_err(err)?;
 if size<=0||size>asset_limit(&role) as i64||asset_slot(&role,&name)?!=slot{return Err("Original incompatible.".into());}
 let id=if preserve_id{
  dest.execute("INSERT INTO assets(id,module_id,role,slot,name,version,sha256,size,active,data,created_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)",params![old_id,module,role,slot,name,ver,hash,size,active,rusqlite::blob::ZeroBlob(size as i32),created]).map_err(err)?;old_id
 }else{
  dest.execute("INSERT INTO assets(module_id,role,slot,name,version,sha256,size,active,data,created_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",params![module,role,slot,name,ver,hash,size,active,rusqlite::blob::ZeroBlob(size as i32),created]).map_err(err)?;dest.last_insert_rowid()
 };
 let mut target=dest.blob_open(rusqlite::DatabaseName::Main,"assets","data",id,false).map_err(err)?;
 copy_blob_verified(source,old_id,size as u64,&hash,Some(&mut target))
}
fn snapshot(c:&Connection,dir:&Path,prefix:&str,required:bool)->R<(tempfile::TempPath,Preview)>{
 std::fs::create_dir_all(dir).map_err(err)?;
 let path=tempfile::Builder::new().prefix(prefix).suffix(".sqlite3").tempfile_in(dir).map_err(err)?.into_temp_path();
 let p={let mut d=database(&path)?;let tx=d.transaction().map_err(err)?;let p=transfer(c,Some(&tx),required)?;tx.commit().map_err(err)?;verify_schema(&d)?;p};
 std::fs::OpenOptions::new().read(true).write(true).open(&path).map_err(err)?.sync_all().map_err(err)?;
 Ok((path,p))
}
fn stage(path:&Path,dir:&Path)->R<Stage>{
 let c=source(path)?;let tx=c.unchecked_transaction().map_err(err)?;
 let (path,mut preview)=snapshot(&tx,dir,"inspection-",true)?;
 preview.token=path.file_name().and_then(|x|x.to_str()).ok_or("Ruta inválida.")?.to_owned();
 Ok(Stage{path,preview})
}
fn apply(c:&mut Connection,stage:&Stage,dir:&Path,expected:Option<&str>)->R<PathBuf>{
 let s=source(&stage.path)?;let src=s.unchecked_transaction().map_err(err)?;
 let preview=transfer(&src,None,true)?;
 if preview.payload!=stage.preview.payload||preview.assets!=stage.preview.assets||preview.asset_bytes!=stage.preview.asset_bytes{return Err("La copia inspeccionada ha cambiado.".into())}
 let tx=c.transaction_with_behavior(TransactionBehavior::Immediate).map_err(err)?;
 if super::load(&tx)?.as_deref()!=expected{return Err("La biblioteca activa ha cambiado. Cancela y vuelve a inspeccionar.".into())}
 // The safety copy is durable and independent before the first deletion.
 let (safety,_)=snapshot(&tx,dir,"FP360_antes_de_restaurar-",false)?;
 let saved=safety.keep().map_err(err)?;
 tx.execute_batch("DELETE FROM assets; DELETE FROM library;").map_err(err)?;
 transfer(&src,Some(&tx),true)?;
 verify_schema(&tx)?;
 tx.commit().map_err(err)?;
 Ok(saved)
}
#[tauri::command]
pub async fn inspect_restore(app:tauri::AppHandle,state:tauri::State<'_,RestoreState>,password:Option<String>)->R<Option<Preview>>{
 {state.0.lock().map_err(err)?.take();}
 let secret=zeroize::Zeroizing::new(password.unwrap_or_default());
 let Some(file)=rfd::AsyncFileDialog::new().add_filter("Copia FP360",&["sqlite3","fp360"]).pick_file().await else{return Ok(None)};
 let dir=app.path().app_data_dir().map_err(err)?.join("recovery");
 let staged=if super::encrypted::is_encrypted(file.path())?{
  if secret.is_empty(){return Err("Archivo cifrado: introduce la contraseña de la copia antes de seleccionarlo.".into());}
  std::fs::create_dir_all(&dir).map_err(err)?;
  let mut plain=tempfile::Builder::new().prefix("decrypt-").suffix(".sqlite3").tempfile_in(&dir).map_err(err)?;
  super::encrypted::decrypt_file(file.path(),plain.as_file_mut(),&secret)?;
  let path=plain.into_temp_path();stage(&path,&dir)?
 }else{
  if !secret.is_empty(){return Err("El archivo seleccionado no es una copia cifrada FP360.".into());}
  stage(file.path(),&dir)?
 };
 let preview=staged.preview.clone();*state.0.lock().map_err(err)?=Some(staged);Ok(Some(preview))
}
#[tauri::command]
pub fn cancel_restore(state:tauri::State<'_,RestoreState>)->R<()>{state.0.lock().map_err(err)?.take();Ok(())}
#[tauri::command]
pub fn apply_restore(app:tauri::AppHandle,state:tauri::State<'_,RestoreState>,token:String,expected:Option<String>)->R<String>{
 let mut guard=state.0.lock().map_err(err)?;
 let staged=guard.take().ok_or("Inspecciona primero una copia.")?;
 if staged.preview.token!=token{return Err("Inspección caducada.".into())}
 let dir=app.path().app_data_dir().map_err(err)?;
 let mut c=super::connect(&app)?;
 apply(&mut c,&staged,&dir.join("recovery"),expected.as_deref()).map(|p|p.to_string_lossy().into_owned())
}
// A portable module uses the same validated schema as a full backup. Credentials
// are in a different, DPAPI-protected directory and cannot enter this transfer.
pub(crate) fn export_module_to(c:&Connection,module_id:&str,include_evaluation:bool,target:&Path)->R<()>{
 if target.exists(){return Err("Elige otro nombre: no se sobrescriben archivos.".into())}
 let tx=c.unchecked_transaction().map_err(err)?;
 let raw=super::load(&tx)?.ok_or("Biblioteca vacía.")?;
 let mut root:serde_json::Value=serde_json::from_str(&raw).map_err(err)?;
 let mut module=root["modules"].as_array().and_then(|a|a.iter().find(|m|m["id"].as_str()==Some(module_id))).cloned().ok_or("Módulo no encontrado.")?;
 if !include_evaluation{
  if module["gradeBook"]["plan"].is_object(){module["gradeBook"]["plan"]["students"]=serde_json::json!([]);}
  if module["gradeBook"].is_object(){module["gradeBook"]["records"]=serde_json::json!([]);}
  module["apiLedger"]=serde_json::json!({"limit":0,"budget":0,"rates":[],"entries":[]});
 }
 let first=module["units"].as_array().and_then(|a|a.first()).and_then(|u|u["id"].as_str()).ok_or("Unidad sin identificador.")?.to_owned();
 root=serde_json::json!({"version":1,"modules":[module],"mid":module_id,"uid":first});
 let payload=root.to_string();validate(&payload)?;
 let temp=tempfile::Builder::new().prefix("fp360-module-").suffix(".sqlite3").tempfile_in(target.parent().ok_or("Carpeta no válida.")?).map_err(err)?.into_temp_path();
 {
  let mut dest=database(&temp)?;let d=dest.transaction().map_err(err)?;
  super::store(&d,&payload)?;
  let mut st=tx.prepare("SELECT id,module_id,role,slot,name,version,sha256,size,active,created_at FROM assets WHERE module_id=?1 ORDER BY id").map_err(err)?;
  let mut rows=st.query([module_id]).map_err(err)?;
  while let Some(r)=rows.next().map_err(err)?{
   copy_row_blob(&tx,&d,r,true)?;
  }
  d.commit().map_err(err)?;transfer(&dest,None,true)?;
 }
 std::fs::OpenOptions::new().read(true).write(true).open(&temp).map_err(err)?.sync_all().map_err(err)?;
 temp.persist_noclobber(target).map_err(err)?;Ok(())
}
#[tauri::command]
pub async fn export_module(app:tauri::AppHandle,module_id:String,include_evaluation:bool)->R<bool>{
 let Some(file)=rfd::AsyncFileDialog::new().set_file_name("FP360_modulo_portable_RESERVADO.sqlite3").add_filter("Módulo FP360",&["sqlite3"]).save_file().await else{return Ok(false)};
 export_module_to(&super::connect(&app)?,&module_id,include_evaluation,file.path())?;Ok(true)
}
fn ids(root:&serde_json::Value)->R<HashSet<String>>{
 let mut all=HashSet::new();
 for m in root["modules"].as_array().ok_or("Módulos inválidos.")?{
  for v in std::iter::once(m).chain(m["units"].as_array().ok_or("Unidades inválidas.")?.iter()){
   let id=v["id"].as_str().filter(|x|!x.is_empty()&&x.len()<=128).ok_or("Identificador inválido.")?;
   if !all.insert(id.to_owned()){return Err("Identificadores duplicados.".into())}
  }
 }
 Ok(all)
}
fn merge(c:&mut Connection,stage:&Stage,dir:&Path,expected:Option<&str>)->R<(String,PathBuf)>{
 let s=source(&stage.path)?;let src=s.unchecked_transaction().map_err(err)?;
 let preview=transfer(&src,None,true)?;
 if preview.payload!=stage.preview.payload||preview.assets!=stage.preview.assets||preview.asset_bytes!=stage.preview.asset_bytes{return Err("La copia inspeccionada ha cambiado.".into())}
 let incoming:serde_json::Value=serde_json::from_str(preview.payload.as_deref().ok_or("Falta biblioteca.")?).map_err(err)?;
 if preview.orphan_assets>0{return Err("La copia contiene originales huérfanos. Exporta un módulo portable o usa restauración completa.".into())}
 let tx=c.transaction_with_behavior(TransactionBehavior::Immediate).map_err(err)?;
 let current=super::load(&tx)?;
 if current.as_deref()!=expected{return Err("La biblioteca activa ha cambiado.".into())}
 let mut root=match current{Some(raw)=>serde_json::from_str::<serde_json::Value>(&raw).map_err(err)?,None=>serde_json::json!({"version":1,"modules":[]})};
 let old=ids(&root)?;let new=ids(&incoming)?;
 if !old.is_disjoint(&new){return Err("Ya existe un módulo o unidad con el mismo identificador. No se sobrescribe ni se mezclan versiones; usa una restauración completa si deseas sustituir la biblioteca.".into())}
 for m in incoming["modules"].as_array().ok_or("Módulos inválidos.")?{
  let id=m["id"].as_str().ok_or("Identificador inválido.")?;
  let count:i64=tx.query_row("SELECT count(*) FROM assets WHERE module_id=?1",[id],|r|r.get(0)).map_err(err)?;
  if count>0{return Err("Existen originales previos con el mismo identificador; se cancela la incorporación.".into())}
  root["modules"].as_array_mut().ok_or("Módulos inválidos.")?.push(m.clone());
 }
 let first=&incoming["modules"][0];root["mid"]=first["id"].clone();root["uid"]=first["units"][0]["id"].clone();
 let payload=root.to_string();validate(&payload)?;
 let (safety,_)=snapshot(&tx,dir,"FP360_antes_de_incorporar-",false)?;let saved=safety.keep().map_err(err)?;
 // Remap only the local SQLite primary key. Module/unit/version identifiers
 // and the asset metadata/hash/order remain unchanged.
 let mut st=src.prepare("SELECT id,module_id,role,slot,name,version,sha256,size,active,created_at FROM assets ORDER BY id").map_err(err)?;
 let mut rows=st.query([]).map_err(err)?;
 while let Some(r)=rows.next().map_err(err)?{
  copy_row_blob(&src,&tx,r,false)?;
 }
 super::store(&tx,&payload)?;transfer(&tx,None,true)?;tx.commit().map_err(err)?;
 Ok((payload,saved))
}
#[derive(Serialize)]#[serde(rename_all="camelCase")]
pub struct MergeResult{payload:String,previous:String}
#[tauri::command]
pub fn apply_merge(app:tauri::AppHandle,state:tauri::State<'_,RestoreState>,token:String,expected:Option<String>)->R<MergeResult>{
 let mut guard=state.0.lock().map_err(err)?;let staged=guard.take().ok_or("Inspecciona primero una copia.")?;
 if staged.preview.token!=token{return Err("Inspección caducada.".into())}
 let dir=app.path().app_data_dir().map_err(err)?;let mut c=super::connect(&app)?;
 let (payload,previous)=merge(&mut c,&staged,&dir.join("recovery"),expected.as_deref())?;
 Ok(MergeResult{payload,previous:previous.to_string_lossy().into_owned()})
}
// Append a new academic edition in a transaction. No existing module is updated.
fn fork_edition(c:&mut Connection,source_id:&str,module:&serde_json::Value,copy_assets:bool,expected:&str)->R<String>{
 let tx=c.transaction_with_behavior(TransactionBehavior::Immediate).map_err(err)?;
 if super::load(&tx)?.as_deref()!=Some(expected){return Err("La biblioteca ha cambiado.".into())}
 let mut root:serde_json::Value=serde_json::from_str(expected).map_err(err)?;
 let source=root["modules"].as_array().and_then(|a|a.iter().find(|m|m["id"].as_str()==Some(source_id))).ok_or("Edición de origen no encontrada.")?;
 let id=module["id"].as_str().ok_or("Identificador de edición inválido.")?;
 if module["edition"]["parent"].as_str()!=Some(source_id)||module["code"]!=source["code"]||module["cycle"]!=source["cycle"]||module["module"]!=source["module"]{return Err("Edición de origen incompatible.".into())}
 if !module["gradeBook"]["records"].as_array().is_some_and(|a|a.is_empty())||
    !(module["gradeBook"]["plan"].is_null()||module["gradeBook"]["plan"]["students"].as_array().is_some_and(|a|a.is_empty()))||
    !module["apiLedger"]["entries"].as_array().is_some_and(|a|a.is_empty()){return Err("Una edición nueva no puede heredar registros personales o consumo.".into())}
 if !module["units"].as_array().is_some_and(|a|!a.is_empty()&&a.iter().all(|u|u["batch"].is_null()&&u["production"]["reviews"].as_object().is_some_and(|r|r.is_empty())&&u["production"]["contextReview"]=="")){return Err("La edición contiene aprobaciones o lotes heredados.".into())}
 let incoming=serde_json::json!({"modules":[module]});
 if !ids(&root)?.is_disjoint(&ids(&incoming)?){return Err("Identificadores de edición repetidos.".into())}
 let count:i64=tx.query_row("SELECT count(*) FROM assets WHERE module_id=?1",[id],|r|r.get(0)).map_err(err)?;
 if count>0{return Err("Hay originales con el identificador de destino.".into())}
 if copy_assets{
  let additional:i64=tx.query_row("SELECT COALESCE(SUM(size),0) FROM assets WHERE module_id=?1 AND role<>'media'",[source_id],|r|r.get(0)).map_err(err)?;
  super::check_storage_budget(&tx,additional as u64)?;
  tx.execute("INSERT INTO assets(module_id,role,slot,name,version,sha256,size,active,data,created_at) SELECT ?1,role,slot,name,version,sha256,size,active,data,created_at FROM assets WHERE module_id=?2 AND role<>'media' ORDER BY id",params![id,source_id]).map_err(err)?;
 }
 root["modules"].as_array_mut().ok_or("Biblioteca inválida.")?.push(module.clone());
 root["mid"]=module["id"].clone();root["uid"]=module["units"][0]["id"].clone();
 let payload=root.to_string();super::store(&tx,&payload)?;transfer(&tx,None,true)?;tx.commit().map_err(err)?;Ok(payload)
}
#[tauri::command]
pub fn create_edition(app:tauri::AppHandle,source_id:String,module:serde_json::Value,copy_assets:bool,expected:String)->R<String>{
 fork_edition(&mut super::connect(&app)?,&source_id,&module,copy_assets,&expected)
}
// Explicit conflict resolution for ONE edition: replace only after a safety
// snapshot, never merge grades from two divergent histories.
fn replace_edition(c:&mut Connection,stage:&Stage,dir:&Path,expected:Option<&str>)->R<(String,PathBuf)>{
 let s=source(&stage.path)?;let src=s.unchecked_transaction().map_err(err)?;
 let preview=transfer(&src,None,true)?;
 if preview.modules!=1||preview.orphan_assets>0||preview.payload!=stage.preview.payload||preview.assets!=stage.preview.assets||preview.asset_bytes!=stage.preview.asset_bytes{return Err("Se necesita una copia inspeccionada de una sola edición, sin originales huérfanos.".into())}
 let incoming:serde_json::Value=serde_json::from_str(preview.payload.as_deref().ok_or("Falta biblioteca.")?).map_err(err)?;
 let new=&incoming["modules"][0];let id=new["id"].as_str().ok_or("Identificador inválido.")?;
 let tx=c.transaction_with_behavior(TransactionBehavior::Immediate).map_err(err)?;
 let current=super::load(&tx)?;
 if current.as_deref()!=expected{return Err("La biblioteca activa ha cambiado.".into())}
 let mut root:serde_json::Value=serde_json::from_str(current.as_deref().ok_or("Biblioteca vacía.")?).map_err(err)?;
 let pos=root["modules"].as_array().and_then(|a|a.iter().position(|m|m["id"].as_str()==Some(id))).ok_or("No existe la edición que se pretende actualizar.")?;
 let old=&root["modules"][pos];
 if old["code"]!=new["code"]||old["cycle"]!=new["cycle"]||old["module"]!=new["module"]{return Err("La edición de destino no coincide con el módulo de origen.".into())}
 root["modules"][pos]=new.clone();ids(&root)?;
 root["mid"]=new["id"].clone();root["uid"]=new["units"][0]["id"].clone();
 let payload=root.to_string();validate(&payload)?;
 let (safety,_)=snapshot(&tx,dir,"FP360_antes_de_actualizar_edicion-",false)?;let saved=safety.keep().map_err(err)?;
 tx.execute("DELETE FROM assets WHERE module_id=?1",[id]).map_err(err)?;
 let mut st=src.prepare("SELECT id,module_id,role,slot,name,version,sha256,size,active,created_at FROM assets ORDER BY id").map_err(err)?;
 let mut rows=st.query([]).map_err(err)?;
 while let Some(r)=rows.next().map_err(err)?{
  copy_row_blob(&src,&tx,r,false)?;
 }
 super::store(&tx,&payload)?;transfer(&tx,None,true)?;tx.commit().map_err(err)?;Ok((payload,saved))
}
#[tauri::command]
pub fn apply_edition_update(app:tauri::AppHandle,state:tauri::State<'_,RestoreState>,token:String,expected:Option<String>)->R<MergeResult>{
 let mut guard=state.0.lock().map_err(err)?;let staged=guard.take().ok_or("Inspecciona primero una copia.")?;
 if staged.preview.token!=token{return Err("Inspección caducada.".into())}
 let dir=app.path().app_data_dir().map_err(err)?;let mut c=super::connect(&app)?;
 let (payload,previous)=replace_edition(&mut c,&staged,&dir.join("recovery"),expected.as_deref())?;
 Ok(MergeResult{payload,previous:previous.to_string_lossy().into_owned()})
}
#[cfg(test)]
mod tests{
 use super::*;
 fn payload(name:&str)->String{serde_json::json!({"version":1,"modules":[{"id":"m","module":name,"units":[{"id":"u","editorialDocs":[{"id":"doc"}]}],"gradeBook":{"records":[{"id":"grade"}]}}]}).to_string()}
 #[test]fn restore_roundtrip_and_previous_copy(){
  let dir=tempfile::tempdir().unwrap();let mut live=database(&dir.path().join("live.sqlite3")).unwrap();
  let old=payload("Old");super::super::store(&live,&old).unwrap();super::super::add_original(&mut live,"m","cover","old.png",b"old").unwrap();
  let path=dir.path().join("source.sqlite3");let mut other=database(&path).unwrap();let new=payload("New");super::super::store(&other,&new).unwrap();
  super::super::add_original(&mut other,"m","cover","new.png",b"one").unwrap();super::super::add_original(&mut other,"m","cover","new.png",b"two").unwrap();drop(other);
  let staged=stage(&path,dir.path()).unwrap();assert_eq!(staged.preview.assets,2);assert_eq!(staged.preview.grade_records,1);
  assert!(apply(&mut live,&staged,dir.path(),Some("wrong")).is_err());
  assert_eq!(super::super::load(&live).unwrap().as_deref(),Some(old.as_str()));
  let saved=apply(&mut live,&staged,dir.path(),Some(&old)).unwrap();
  assert_eq!(super::super::load(&live).unwrap().as_deref(),Some(new.as_str()));assert_eq!(super::super::assets(&live,"m").unwrap().len(),2);
  let previous=source(&saved).unwrap();assert_eq!(super::super::load(&previous).unwrap().as_deref(),Some(old.as_str()));
  assert_eq!(super::super::assets(&previous,"m").unwrap().len(),1);
  let rollback=stage(&saved,dir.path()).unwrap();apply(&mut live,&rollback,dir.path(),Some(&new)).unwrap();assert_eq!(super::super::load(&live).unwrap().as_deref(),Some(old.as_str()));
 }
 #[test]fn portable_module_and_merge_keep_versions_and_existing_projects(){
  let dir=tempfile::tempdir().unwrap();
  let mut origin=database(Path::new(":memory:")).unwrap();
  let raw=serde_json::json!({"version":1,"mid":"m","uid":"u","modules":[{"id":"m","module":"Portable","units":[{"id":"u","editorialDocs":[{"id":"doc"}]}],"gradeBook":{"plan":{"students":[{"code":"FICTICIO","group":"G"}]},"records":[{"id":"grade"}]},"apiLedger":{"entries":[{"id":"request"}]}},{"id":"extra","units":[{"id":"extra-u"}]}]}).to_string();
  super::super::store(&origin,&raw).unwrap();
  super::super::add_original(&mut origin,"m","cover","cover.png",b"old").unwrap();
  super::super::add_original(&mut origin,"m","cover","cover.png",b"new").unwrap();
  super::super::add_original(&mut origin,"extra","cover","extra.png",b"excluded").unwrap();
  let shared=dir.path().join("shared.sqlite3");
  export_module_to(&origin,"m",false,&shared).unwrap();
  let stage_shared=stage(&shared,dir.path()).unwrap();
  assert_eq!(stage_shared.preview.modules,1);assert_eq!(stage_shared.preview.assets,2);assert_eq!(stage_shared.preview.grade_records,0);
  assert!(!stage_shared.preview.payload.as_ref().unwrap().contains("FICTICIO"));
  let private=dir.path().join("private.sqlite3");
  export_module_to(&origin,"m",true,&private).unwrap();
  let st=stage(&private,dir.path()).unwrap();assert_eq!(st.preview.grade_records,1);assert!(st.preview.payload.as_ref().unwrap().contains("FICTICIO"));
  let mut live=database(Path::new(":memory:")).unwrap();
  let old=serde_json::json!({"version":1,"modules":[{"id":"dest","units":[{"id":"dest-u"}]}],"mid":"dest","uid":"dest-u"}).to_string();
  super::super::store(&live,&old).unwrap();super::super::add_original(&mut live,"dest","cover","dest.png",b"existing").unwrap();
  let (result,safety)=merge(&mut live,&st,dir.path(),Some(&old)).unwrap();
  let j:serde_json::Value=serde_json::from_str(&result).unwrap();
  assert_eq!(j["modules"].as_array().unwrap().len(),2);assert_eq!(j["mid"],"m");
  assert_eq!(super::super::assets(&live,"dest").unwrap().len(),1);assert_eq!(super::super::assets(&live,"m").unwrap().len(),2);
  assert_eq!(super::super::load(&source(&safety).unwrap()).unwrap().as_deref(),Some(old.as_str()));
  assert!(merge(&mut live,&st,dir.path(),Some(&result)).is_err());
  assert_eq!(super::super::load(&live).unwrap().as_deref(),Some(result.as_str()));
  assert!(export_module_to(&origin,"m",true,&private).is_err());
 }
 #[test]fn fork_academic_edition_preserves_source_and_graphic_versions(){
  let mut c=database(Path::new(":memory:")).unwrap();
  let old=serde_json::json!({"version":1,"modules":[{"id":"m","code":"0441","cycle":"GA","module":"TEB","units":[{"id":"u"}],"gradeBook":{"records":[{"id":"grade"}]}}],"mid":"m","uid":"u"}).to_string();
  super::super::store(&c,&old).unwrap();
  super::super::add_original(&mut c,"m","cover","cover.png",b"old").unwrap();
  super::super::add_original(&mut c,"m","cover","cover.png",b"new").unwrap();
  let new=serde_json::json!({"id":"m2","code":"0441","cycle":"GA","module":"TEB","edition":{"parent":"m","lineage":"m","academicYear":"2027/2028","label":"A"},"units":[{"id":"u2","batch":null,"production":{"reviews":{},"contextReview":""}}],"gradeBook":{"plan":null,"records":[]},"apiLedger":{"entries":[]}});
  let result=fork_edition(&mut c,"m",&new,true,&old).unwrap();
  let j:serde_json::Value=serde_json::from_str(&result).unwrap();
  assert_eq!(j["modules"][0]["gradeBook"]["records"][0]["id"],"grade");
  assert_eq!(j["modules"][1]["id"],"m2");assert_eq!(j["mid"],"m2");
  assert_eq!(super::super::assets(&c,"m").unwrap().len(),2);
  assert_eq!(super::super::assets(&c,"m2").unwrap().len(),2);
  let mut bad=new.clone();bad["id"]="m3".into();bad["units"][0]["id"]="u3".into();bad["gradeBook"]["records"]=serde_json::json!([{"id":"forbidden"}]);
  assert!(fork_edition(&mut c,"m",&bad,true,&result).is_err());
  assert_eq!(super::super::load(&c).unwrap().as_deref(),Some(result.as_str()));
 }
 #[test]fn update_one_edition_preserves_other_modules_and_previous_snapshot(){
  let d=tempfile::tempdir().unwrap();let mut live=database(Path::new(":memory:")).unwrap();
  let old=serde_json::json!({"version":1,"modules":[{"id":"m","code":"0441","cycle":"GA","module":"TEB","units":[{"id":"u"}],"gradeBook":{"records":[{"id":"old"}]}},{"id":"b","units":[{"id":"bu"}]}],"mid":"m","uid":"u"}).to_string();
  super::super::store(&live,&old).unwrap();super::super::add_original(&mut live,"m","cover","cover.png",b"old").unwrap();super::super::add_original(&mut live,"b","cover","other.png",b"other").unwrap();
  let p=d.path().join("incoming.sqlite3");let mut origin=database(&p).unwrap();
  let new=serde_json::json!({"version":1,"modules":[{"id":"m","code":"0441","cycle":"GA","module":"TEB","units":[{"id":"u"}],"gradeBook":{"records":[{"id":"new"}]}}],"mid":"m","uid":"u"}).to_string();
  super::super::store(&origin,&new).unwrap();super::super::add_original(&mut origin,"m","cover","cover.png",b"new").unwrap();drop(origin);
  let st=stage(&p,d.path()).unwrap();assert!(replace_edition(&mut live,&st,d.path(),Some("wrong")).is_err());
  let (result,safety)=replace_edition(&mut live,&st,d.path(),Some(&old)).unwrap();
  let j:serde_json::Value=serde_json::from_str(&result).unwrap();
  assert_eq!(j["modules"][0]["gradeBook"]["records"][0]["id"],"new");assert_eq!(j["modules"][1]["id"],"b");
  assert_eq!(super::super::assets(&live,"b").unwrap().len(),1);
  let previous=source(&safety).unwrap();assert_eq!(super::super::load(&previous).unwrap().as_deref(),Some(old.as_str()));
 }
 #[test]fn reject_corrupt_or_unexpected_schema(){
  let dir=tempfile::tempdir().unwrap();let p=dir.path().join("bad.sqlite3");
  let mut c=database(&p).unwrap();super::super::store(&c,&payload("Test")).unwrap();super::super::add_original(&mut c,"m","cover","a.png",b"image").unwrap();
  c.execute("UPDATE assets SET sha256='bad'",[]).unwrap();assert!(stage(&p,dir.path()).is_err());
  c.execute("CREATE TABLE unexpected(x)",[]).unwrap();assert!(stage(&p,dir.path()).is_err());
 }
 #[test]fn rollback_on_destination_constraint(){
  let dir=tempfile::tempdir().unwrap();let p=dir.path().join("src.sqlite3");let mut c=database(&p).unwrap();super::super::store(&c,&payload("New")).unwrap();super::super::add_original(&mut c,"m","cover","a.png",b"image").unwrap();drop(c);
  let st=stage(&p,dir.path()).unwrap();let mut live=database(Path::new(":memory:")).unwrap();let old=payload("Old");super::super::store(&live,&old).unwrap();
  // Simulate failure after deleting rows, inside a real transaction.
  {let tx=live.transaction().unwrap();tx.execute_batch("DELETE FROM library").unwrap();assert!(tx.execute("INSERT INTO library(id,payload,updated_at) VALUES(2,'x','x')",[]).is_err());}
  assert_eq!(super::super::load(&live).unwrap().as_deref(),Some(old.as_str()));assert_eq!(st.preview.modules,1);
 }
}
