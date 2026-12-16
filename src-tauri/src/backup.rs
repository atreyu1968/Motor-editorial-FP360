//! Opt-in rotating local snapshots. Runs only while FP360 is open.
use super::{backup_to,connect,err,R};
use serde::{Deserialize,Serialize};
use std::{path::Path,sync::Mutex,time::{SystemTime,UNIX_EPOCH}};
use tauri::Manager;
#[derive(Clone,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub struct Settings{enabled:bool,interval_days:u32,keep:u32,last_backup:u64}
impl Default for Settings{fn default()->Self{Self{enabled:false,interval_days:1,keep:7,last_backup:0}}}
#[derive(Default)]pub struct BackupLock(Mutex<()>);
fn now()->R<u64>{Ok(SystemTime::now().duration_since(UNIX_EPOCH).map_err(err)?.as_secs())}
fn checked(s:&Settings)->R<()>{if !matches!(s.interval_days,1|7)||!(1..=30).contains(&s.keep){return Err("Intervalo o retención no admitidos.".into())}Ok(())}
fn load(dir:&Path)->R<Settings>{
 let path=dir.join("automatic-backup.json");
 let s=match std::fs::read(path){Ok(raw)=>serde_json::from_slice::<Settings>(&raw).map_err(err)?,Err(e) if e.kind()==std::io::ErrorKind::NotFound=>Settings::default(),Err(e)=>return Err(err(e))};checked(&s)?;Ok(s)
}
fn save(dir:&Path,s:&Settings)->R<()>{
 checked(s)?;std::fs::create_dir_all(dir).map_err(err)?;
 let mut tmp=tempfile::NamedTempFile::new_in(dir).map_err(err)?;
 std::io::Write::write_all(&mut tmp,&serde_json::to_vec(s).map_err(err)?).map_err(err)?;
 tmp.as_file().sync_all().map_err(err)?;tmp.persist(dir.join("automatic-backup.json")).map_err(err)?;Ok(())
}
fn due(s:&Settings,t:u64)->bool{s.enabled&&(s.last_backup==0||t>=s.last_backup.saturating_add(u64::from(s.interval_days)*86400))}
fn prune(dir:&Path,keep:u32)->R<()>{
 let mut files=Vec::new();
 for entry in std::fs::read_dir(dir).map_err(err)?{
  let e=entry.map_err(err)?;if !e.file_type().map_err(err)?.is_file(){continue;}
  let name=e.file_name();let Some(name)=name.to_str() else{continue};
  let Some(stamp)=name.strip_prefix("FP360-auto-").and_then(|n|n.strip_suffix(".sqlite3")) else{continue};
  if stamp.len()!=20||!stamp.bytes().all(|b|b.is_ascii_digit()){continue;}
  files.push((stamp.to_owned(),e.path()));
 }
 files.sort_by(|a,b|b.0.cmp(&a.0));
 for (_,path) in files.into_iter().skip(keep as usize){std::fs::remove_file(path).map_err(err)?;}Ok(())
}
#[tauri::command]pub fn auto_backup_status(app:tauri::AppHandle)->R<Settings>{load(&app.path().app_data_dir().map_err(err)?)}
#[tauri::command]pub fn auto_backup_settings(app:tauri::AppHandle,lock:tauri::State<'_,BackupLock>,enabled:bool,interval_days:u32,keep:u32)->R<Settings>{
 let _guard=lock.0.lock().map_err(err)?;let dir=app.path().app_data_dir().map_err(err)?;
 let previous=load(&dir)?;let s=Settings{enabled,interval_days,keep,last_backup:previous.last_backup};save(&dir,&s)?;Ok(s)
}
#[tauri::command]pub fn auto_backup_tick(app:tauri::AppHandle,lock:tauri::State<'_,BackupLock>)->R<bool>{
 let _guard=lock.0.lock().map_err(err)?;let dir=app.path().app_data_dir().map_err(err)?;let mut s=load(&dir)?;let t=now()?;
 if !due(&s,t){return Ok(false);}
 let c=connect(&app)?;if super::load(&c)?.is_none(){return Ok(false);}
 let folder=dir.join("automatic-backups");std::fs::create_dir_all(&folder).map_err(err)?;
 let target=folder.join(format!("FP360-auto-{:020}.sqlite3",t));backup_to(&c,&target)?;
 s.last_backup=t;save(&dir,&s)?;prune(&folder,s.keep)?;Ok(true)
}
#[cfg(test)]mod tests{
 use super::*;
 #[test]fn opt_in_due_retention(){
  let d=tempfile::tempdir().unwrap();let mut s=Settings::default();assert!(!due(&s,100));s.enabled=true;assert!(due(&s,100));s.last_backup=100;assert!(!due(&s,86499));assert!(due(&s,86500));save(d.path(),&s).unwrap();assert_eq!(load(d.path()).unwrap().last_backup,100);
  for n in 1..=4{std::fs::write(d.path().join(format!("FP360-auto-{:020}.sqlite3",n)),b"x").unwrap();}
  std::fs::write(d.path().join("manual.sqlite3"),b"manual").unwrap();prune(d.path(),2).unwrap();
  assert!(d.path().join("manual.sqlite3").exists());assert!(!d.path().join("FP360-auto-00000000000000000001.sqlite3").exists());assert!(d.path().join("FP360-auto-00000000000000000004.sqlite3").exists());
 }
}
