//! Password-protected portable backup. Versioned format: Argon2id + chunked
//! AES-256-GCM. Each chunk authenticates the complete header and its index.
//! No unauthenticated output is handed to SQLite; no credentials are exported.
use aes_gcm::{Aes256Gcm,KeyInit,Nonce,aead::{Aead,Payload,OsRng,rand_core::RngCore}};
use argon2::{Algorithm,Argon2,Params,Version};
use zeroize::Zeroizing;
use std::{io::{Read,Write},path::Path};
use tauri::Manager;
use super::{R,err};
const MAGIC:&[u8;8]=b"FP360E01";
const HEADER:usize=40;
const CHUNK:usize=1024*1024;
const MAX:u64=super::MAX_LIBRARY_FILE;
fn cipher(password:&str,salt:&[u8])->R<Aes256Gcm>{
 if password.chars().count()<12||password.len()>1024||password.trim().is_empty(){return Err("La contraseña debe tener al menos 12 caracteres y no superar 1024 bytes.".into());}
 let params=Params::new(64*1024,3,1,Some(32)).map_err(|_|"Parámetros de cifrado inválidos.")?;
 let mut key=Zeroizing::new([0u8;32]);
 Argon2::new(Algorithm::Argon2id,Version::V0x13,params).hash_password_into(password.as_bytes(),salt,&mut *key).map_err(|_|"No se pudo derivar la clave de cifrado.")?;
 Aes256Gcm::new_from_slice(&*key).map_err(|_|"No se pudo preparar el cifrado.".into())
}
fn nonce(header:&[u8;HEADER],index:u32)->[u8;12]{let mut n=[0;12];n[..8].copy_from_slice(&header[24..32]);n[8..].copy_from_slice(&index.to_be_bytes());n}
fn aad(header:&[u8;HEADER],index:u32)->[u8;HEADER+4]{let mut a=[0;HEADER+4];a[..HEADER].copy_from_slice(header);a[HEADER..].copy_from_slice(&index.to_be_bytes());a}
fn expected_size(size:u64)->R<u64>{
 if size==0||size>MAX{return Err("Copia vacía o superior a 32 GiB.".into())}
 Ok(HEADER as u64+size+size.div_ceil(CHUNK as u64)*16)
}
pub fn encrypt_file(source:&Path,target:&Path,password:&str)->R<()>{
 if target.exists(){return Err("Elige otro nombre: no se sobrescriben archivos.".into())}
 let mut input=std::fs::File::open(source).map_err(err)?;
 let size=input.metadata().map_err(err)?.len();expected_size(size)?;
 let mut header=[0u8;HEADER];header[..8].copy_from_slice(MAGIC);
 OsRng.try_fill_bytes(&mut header[8..32]).map_err(|_|"No se pudo obtener aleatoriedad segura.")?;
 header[32..].copy_from_slice(&size.to_be_bytes());
 let key=cipher(password,&header[8..24])?;
 let mut out=tempfile::NamedTempFile::new_in(target.parent().ok_or("Carpeta no válida.")?).map_err(err)?;
 out.write_all(&header).map_err(err)?;
 let mut remaining=size;let mut index=0u32;
 let mut plain=Zeroizing::new(vec![0u8;CHUNK]);
 while remaining>0{
  let n=remaining.min(CHUNK as u64) as usize;input.read_exact(&mut plain[..n]).map_err(err)?;
  let encrypted=key.encrypt(Nonce::from_slice(&nonce(&header,index)),Payload{msg:&plain[..n],aad:&aad(&header,index)}).map_err(|_|"No se pudo cifrar el archivo.")?;
  out.write_all(&encrypted).map_err(err)?;remaining-=n as u64;index+=1;
 }
 let mut extra=[0];if input.read(&mut extra).map_err(err)?!=0{return Err("La copia cambió mientras se cifraba.".into())}
 out.as_file().sync_all().map_err(err)?;out.persist_noclobber(target).map_err(err)?;Ok(())
}
pub fn decrypt_file(source:&Path,out:&mut std::fs::File,password:&str)->R<()>{
 let mut input=std::fs::File::open(source).map_err(err)?;let mut header=[0u8;HEADER];input.read_exact(&mut header).map_err(|_|"Archivo cifrado incompleto.")?;
 if &header[..8]!=MAGIC{return Err("Formato cifrado FP360 no reconocido.".into())}
 let size=u64::from_be_bytes(header[32..].try_into().map_err(|_|"Cabecera inválida.")?);
 if input.metadata().map_err(err)?.len()!=expected_size(size)?{return Err("Archivo cifrado truncado o longitud incorrecta.".into())}
 let key=cipher(password,&header[8..24])?;let mut remaining=size;let mut index=0u32;
 while remaining>0{
  let n=remaining.min(CHUNK as u64) as usize;let mut bytes=vec![0;n+16];input.read_exact(&mut bytes).map_err(|_|"Archivo cifrado incompleto.")?;
  let clear=Zeroizing::new(key.decrypt(Nonce::from_slice(&nonce(&header,index)),Payload{msg:&bytes,aad:&aad(&header,index)}).map_err(|_|"Contraseña incorrecta o archivo modificado.")?);
  if clear.len()!=n{return Err("Bloque cifrado inválido.".into())}
  out.write_all(&clear).map_err(err)?;remaining-=n as u64;index+=1;
 }
 let mut extra=[0];if input.read(&mut extra).map_err(err)?!=0{return Err("Datos adicionales no admitidos.".into())}
 out.sync_all().map_err(err)?;Ok(())
}
pub fn is_encrypted(path:&Path)->R<bool>{
 let mut f=std::fs::File::open(path).map_err(err)?;let mut prefix=[0;8];f.read_exact(&mut prefix).map_err(|_|"Archivo incompleto.")?;Ok(&prefix==MAGIC)
}
#[tauri::command]
pub async fn export_encrypted(app:tauri::AppHandle,module_id:Option<String>,include_evaluation:bool,password:String)->R<bool>{
 let secret=Zeroizing::new(password);
 if secret.chars().count()<12||secret.len()>1024{return Err("Introduce una contraseña de al menos 12 caracteres.".into())}
 let Some(file)=rfd::AsyncFileDialog::new().set_file_name("FP360_copia_cifrada.fp360").add_filter("Copia cifrada FP360",&["fp360"]).save_file().await else{return Ok(false)};
 let dir=app.path().app_data_dir().map_err(err)?.join("recovery");std::fs::create_dir_all(&dir).map_err(err)?;
 let work=tempfile::Builder::new().prefix("encrypt-").tempdir_in(&dir).map_err(err)?;
 let plain=work.path().join("snapshot.sqlite3");
 let c=super::connect(&app)?;
 if let Some(id)=module_id{super::restore::export_module_to(&c,&id,include_evaluation,&plain)?;}else{super::backup_to(&c,&plain)?;}
 encrypt_file(&plain,file.path(),&secret)?;Ok(true)
}
#[cfg(test)]mod tests{
 use super::*;
 #[test]fn encrypted_roundtrip_tamper_and_wrong_password(){
  let d=tempfile::tempdir().unwrap();let src=d.path().join("source");let enc=d.path().join("cipher.fp360");
  let mut raw=vec![42u8;CHUNK+123];raw[..b"FP360 fixture plaintext".len()].copy_from_slice(b"FP360 fixture plaintext"); // fixed synthetic material
  std::fs::write(&src,&raw).unwrap();
  let password="fixture-secret-long";
  encrypt_file(&src,&enc,password).unwrap();
  assert!(is_encrypted(&enc).unwrap());
  let bytes=std::fs::read(&enc).unwrap();assert!(!bytes.windows(b"FP360 fixture plaintext".len()).any(|w|w==b"FP360 fixture plaintext"));
  let mut dest=tempfile::NamedTempFile::new_in(d.path()).unwrap();decrypt_file(&enc,dest.as_file_mut(),password).unwrap();assert_eq!(std::fs::read(dest.path()).unwrap(),raw);
  let mut wrong=tempfile::NamedTempFile::new_in(d.path()).unwrap();assert!(decrypt_file(&enc,wrong.as_file_mut(),"wrong-password-long").is_err());
  let mut damaged=bytes.clone();let last=damaged.len()-1;damaged[last]^=1;std::fs::write(&enc,&damaged).unwrap();
  let mut out=tempfile::NamedTempFile::new_in(d.path()).unwrap();assert!(decrypt_file(&enc,out.as_file_mut(),password).is_err());
  std::fs::write(&enc,&bytes[..bytes.len()-1]).unwrap();assert!(decrypt_file(&enc,out.as_file_mut(),password).is_err());
 }
}
