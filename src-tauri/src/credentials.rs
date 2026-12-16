//! Windows DPAPI, current-user scope. Credentials never enter the library.
use serde::{Deserialize,Serialize};
use std::path::{Path,PathBuf};
use tauri::Manager;
type R<T>=Result<T,String>;
const PROVIDERS:[&str;6]=["OpenAI","Gemini","DeepSeek","Anthropic","Qwen","Kimi"];
#[derive(Serialize,Deserialize)]
struct Profile{model:String,key:String}
#[derive(Serialize)]
pub struct Status{provider:String,model:String,configured:bool,unavailable:bool}
fn path(dir:&Path,provider:&str)->R<PathBuf>{
 if !PROVIDERS.contains(&provider){return Err("Proveedor no admitido.".into())}
 Ok(dir.join(format!("{}.dpapi",provider)))
}
fn validate(model:&str,key:&str)->R<()>{
 if model.is_empty()||model.len()>100||!model.bytes().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'-'|b'_'|b'.'))||model.starts_with('.')||key.is_empty()||key.len()>4096||!key.bytes().all(|b|b.is_ascii_graphic()){return Err("Modelo o clave API no válidos.".into())}Ok(())
}
#[cfg(windows)]
mod dpapi{
 use super::R;
 use std::{ffi::c_void,ptr,slice};
 #[repr(C)]struct Blob{len:u32,data:*mut u8}
 #[link(name="crypt32")]
 extern "system"{
  fn CryptProtectData(input:*const Blob,description:*const u16,entropy:*const Blob,reserved:*mut c_void,prompt:*mut c_void,flags:u32,output:*mut Blob)->i32;
  fn CryptUnprotectData(input:*const Blob,description:*mut *mut u16,entropy:*const Blob,reserved:*mut c_void,prompt:*mut c_void,flags:u32,output:*mut Blob)->i32;
 }
 #[link(name="kernel32")]
 extern "system"{fn LocalFree(h:*mut c_void)->*mut c_void;}
 struct Owned(Blob);
 impl Drop for Owned{fn drop(&mut self){unsafe{if !self.0.data.is_null(){for i in 0..self.0.len as usize{ptr::write_volatile(self.0.data.add(i),0);}LocalFree(self.0.data.cast());}}}}
 pub fn transform(input:&[u8],encrypt:bool)->R<Vec<u8>>{
  if input.is_empty()||input.len()>65536{return Err("Credencial protegida inválida.".into())}
  let source=Blob{len:input.len() as u32,data:input.as_ptr() as *mut u8};
  let entropy_bytes=b"MotorEditorialFP360/API/Profile/v1";
  let entropy=Blob{len:entropy_bytes.len() as u32,data:entropy_bytes.as_ptr() as *mut u8};
  let mut out=Owned(Blob{len:0,data:ptr::null_mut()});
  // CRYPTPROTECT_UI_FORBIDDEN; deliberately NOT CRYPTPROTECT_LOCAL_MACHINE.
  let ok=unsafe{if encrypt{CryptProtectData(&source,ptr::null(),&entropy,ptr::null_mut(),ptr::null_mut(),1,&mut out.0)}else{CryptUnprotectData(&source,ptr::null_mut(),&entropy,ptr::null_mut(),ptr::null_mut(),1,&mut out.0)}};
  if ok==0||out.0.data.is_null()||out.0.len==0||out.0.len>65536{return Err("Windows no pudo proteger o abrir la credencial de este usuario.".into())}
  Ok(unsafe{slice::from_raw_parts(out.0.data,out.0.len as usize)}.to_vec())
 }
}
#[cfg(not(windows))]
mod dpapi{use super::R;pub fn transform(_: &[u8],_:bool)->R<Vec<u8>>{Err("El almacén protegido requiere Windows.".into())}}
fn directory(app:&tauri::AppHandle)->R<PathBuf>{Ok(app.path().app_data_dir().map_err(|_|"No se pudo localizar el almacén local.")?.join("credentials"))}
fn read(dir:&Path,provider:&str)->R<Option<Profile>>{
 let p=path(dir,provider)?;
 let meta=match std::fs::metadata(&p){Ok(m)=>m,Err(e) if e.kind()==std::io::ErrorKind::NotFound=>return Ok(None),Err(_)=>return Err("No se pudo leer el almacén protegido.".into())};
 if meta.len()>65536{return Err("Credencial protegida inválida.".into())}
 let cipher=std::fs::read(p).map_err(|_|"No se pudo leer la credencial protegida.")?;
 let mut clear=dpapi::transform(&cipher,false)?;
 let parsed:Result<Profile,_>=serde_json::from_slice(&clear);
 clear.fill(0);
 let profile=parsed.map_err(|_|"Perfil protegido inválido.")?;
 validate(&profile.model,&profile.key)?;Ok(Some(profile))
}
fn write(dir:&Path,provider:&str,profile:&Profile)->R<()>{
 let target=path(dir,provider)?;validate(&profile.model,&profile.key)?;
 let mut clear=serde_json::to_vec(profile).map_err(|_|"No se pudo codificar el perfil.")?;
 let encrypted=dpapi::transform(&clear,true);clear.fill(0);
 let cipher=encrypted?;
 std::fs::create_dir_all(dir).map_err(|_|"No se pudo crear el almacén protegido.")?;
 let mut f=tempfile::NamedTempFile::new_in(dir).map_err(|_|"No se pudo preparar la credencial protegida.")?;
 std::io::Write::write_all(&mut f,&cipher).map_err(|_|"No se pudo guardar la credencial.")?;
 f.as_file().sync_all().map_err(|_|"No se pudo sincronizar la credencial.")?;
 f.persist(target).map_err(|_|"No se pudo sustituir la credencial protegida.")?;Ok(())
}
pub fn resolve(app:&tauri::AppHandle,provider:&str,model:&str,explicit:String)->R<String>{
 if !explicit.is_empty(){validate(model,&explicit)?;return Ok(explicit)}
 let p=read(&directory(app)?,provider)?.ok_or("No hay clave guardada para este proveedor.")?;
 if p.model!=model{return Err("El modelo no coincide con el perfil guardado. Actualiza el perfil o introduce una clave temporal.".into())}
 Ok(p.key)
}
#[tauri::command]
pub fn credential_status(app:tauri::AppHandle)->R<Vec<Status>>{
 let dir=directory(&app)?;
 Ok(PROVIDERS.iter().map(|p|match read(&dir,p){
  Ok(Some(x))=>Status{provider:p.to_string(),model:x.model,configured:true,unavailable:false},
  Ok(None)=>Status{provider:p.to_string(),model:String::new(),configured:false,unavailable:false},
  Err(_)=>Status{provider:p.to_string(),model:String::new(),configured:false,unavailable:true}
 }).collect())
}
#[tauri::command]
pub fn credential_save(app:tauri::AppHandle,provider:String,model:String,api_key:String)->R<()>{
 write(&directory(&app)?,&provider,&Profile{model,key:api_key})
}
#[tauri::command]
pub fn credential_delete(app:tauri::AppHandle,provider:String)->R<()>{
 match std::fs::remove_file(path(&directory(&app)?,&provider)?){Ok(())=>Ok(()),Err(e) if e.kind()==std::io::ErrorKind::NotFound=>Ok(()),Err(_)=>Err("No se pudo retirar la credencial.".into())}
}
#[cfg(test)]mod tests{
 use super::*;
 #[test]fn reject_invalid(){assert!(path(Path::new("."),"../escape").is_err());assert!(validate("m","").is_err());assert!(validate("../m","test").is_err());assert!(validate("model-1","fixture-key").is_ok());}
 #[cfg(windows)]
 #[test]fn protected_roundtrip_and_replacement(){
  let d=tempfile::tempdir().unwrap();let key="FP360-FICTITIOUS-SECRET-DO-NOT-USE";
  write(d.path(),"OpenAI",&Profile{model:"fixture".into(),key:key.into()}).unwrap();
  let raw=std::fs::read(path(d.path(),"OpenAI").unwrap()).unwrap();
  assert!(!raw.windows(key.len()).any(|x|x==key.as_bytes()));
  assert_eq!(read(d.path(),"OpenAI").unwrap().unwrap().key,key);
  assert!(read(d.path(),"Gemini").unwrap().is_none());
  for p in ["Qwen","Kimi"]{write(d.path(),p,&Profile{model:"fixture".into(),key:"fictional-provider-key".into()}).unwrap();assert_eq!(read(d.path(),p).unwrap().unwrap().key,"fictional-provider-key");}
  write(d.path(),"Anthropic",&Profile{model:"claude-fixture".into(),key:"fictional-claude-key".into()}).unwrap();assert_eq!(read(d.path(),"Anthropic").unwrap().unwrap().model,"claude-fixture");
  write(d.path(),"OpenAI",&Profile{model:"fixture2".into(),key:"other".into()}).unwrap();
  assert_eq!(read(d.path(),"OpenAI").unwrap().unwrap().model,"fixture2");
  std::fs::write(path(d.path(),"OpenAI").unwrap(),b"corrupt").unwrap();
  assert!(read(d.path(),"OpenAI").is_err());
 }
}
