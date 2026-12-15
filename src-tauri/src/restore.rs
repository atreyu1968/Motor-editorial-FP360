use super::{database,validate,asset_slot,err,R,MAX_ASSET,MAX_BYTES};
use rusqlite::{Connection,OpenFlags,params,OptionalExtension,TransactionBehavior};
use serde::Serialize;
use sha2::{Digest,Sha256};
use std::{path::{Path,PathBuf},sync::Mutex,collections::HashSet};
use tauri::Manager;
const MAX_DB:u64=2*1024*1024*1024;
#[derive(Clone,Serialize,Debug)]
#[serde(rename_all="camelCase")]
pub struct Preview{
 token:String,payload:Option<String>,modules:usize,units:usize,materials:usize,grade_records:usize,assets:usize,orphan_assets:usize,asset_bytes:u64
}
struct Stage{path:tempfile::TempPath,preview:Preview}
#[derive(Default)]
pub struct RestoreState(Mutex<Option<Stage>>);
fn source(path:&Path)->R<Connection>{
 if std::fs::metadata(path).map_err(err)?.len()>MAX_DB{return Err("Copia superior a 2 GiB.".into())}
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
 let mut st=c.prepare("SELECT id,module_id,role,slot,name,version,sha256,size,active,length(data),data,created_at FROM assets ORDER BY id").map_err(err)?;
 let mut rows=st.query([]).map_err(err)?;
 while let Some(r)=rows.next().map_err(err)?{
  let id:i64=r.get(0).map_err(err)?;let module:String=r.get(1).map_err(err)?;let role:String=r.get(2).map_err(err)?;let slot:String=r.get(3).map_err(err)?;let name:String=r.get(4).map_err(err)?;
  let ver:i64=r.get(5).map_err(err)?;let hash:String=r.get(6).map_err(err)?;let size:i64=r.get(7).map_err(err)?;let enabled:i64=r.get(8).map_err(err)?;let length:i64=r.get(9).map_err(err)?;
  if id<=0||module.is_empty()||module.len()>128||ver<1||asset_slot(&role,&name)?!=slot||!matches!(enabled,0|1)||size<=0||size>MAX_ASSET as i64||size!=length{return Err("Metadatos de original incompatibles.".into())}
  if !versions.insert((module.clone(),slot.clone(),ver))||(enabled==1&&!active.insert((module.clone(),slot.clone()))){return Err("Versiones de originales duplicadas.".into())}
  p.assets+=1;p.asset_bytes+=size as u64;
  if p.assets>50000||p.asset_bytes>MAX_DB{return Err("Límite de originales excedido.".into())}
  let data:Vec<u8>=r.get(10).map_err(err)?;let created:String=r.get(11).map_err(err)?;
  if format!("{:x}",Sha256::digest(&data))!=hash{return Err(format!("Huella SHA-256 incorrecta: {}",name))}
  if !ids.contains(&module){p.orphan_assets+=1}
  if let Some(d)=dest{d.execute("INSERT INTO assets(id,module_id,role,slot,name,version,sha256,size,active,data,created_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)",params![id,module,role,slot,name,ver,hash,size,enabled,data,created]).map_err(err)?;}
 }
 Ok(p)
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
pub async fn inspect_restore(app:tauri::AppHandle,state:tauri::State<'_,RestoreState>)->R<Option<Preview>>{
 {state.0.lock().map_err(err)?.take();}
 let Some(file)=rfd::AsyncFileDialog::new().add_filter("Copia FP360 SQLite",&["sqlite3"]).pick_file().await else{return Ok(None)};
 let dir=app.path().app_data_dir().map_err(err)?.join("recovery");
 let staged=stage(file.path(),&dir)?;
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
