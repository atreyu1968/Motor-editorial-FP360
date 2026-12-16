//! Fetch public legal sources only. No API credentials, project or student data.
use serde::Serialize;
use std::time::Duration;
use reqwest::Url;
const LIMIT:usize=6*1024*1024;
type R<T>=Result<T,String>;
fn allowed(raw:&str)->R<Url>{
 let u=Url::parse(raw).map_err(|_|"URL normativa inválida.")?;
 if u.scheme()!="https"||!u.username().is_empty()||u.password().is_some()||u.port().is_some()||u.fragment().is_some(){return Err("Solo HTTPS oficial sin credenciales ni fragmentos.".into())}
 let path=u.path();
 let ok=match u.host_str(){
  Some("www.boe.es")=>path=="/buscar/act.php"&&u.query_pairs().count()==1&&u.query_pairs().any(|(k,v)|k=="id"&&boe_id(&v)),
  Some("www.gobiernodecanarias.org")=>u.query().is_none()&&(path.starts_with("/boc/")&&path.ends_with(".html")||path.starts_with("/educacion/web/")&&(path.ends_with('/')||path.ends_with("/index.html"))),
  _=>false
 };
 if !ok{return Err("Fuente no admitida. Selecciona páginas HTML oficiales BOE o Gobierno de Canarias.".into())}Ok(u)
}
fn boe_id(v:&str)->bool{
 let p:Vec<_>=v.split('-').collect();p.len()==4&&p[0]=="BOE"&&p[1]=="A"&&p[2].len()==4&&p[2].bytes().all(|b|b.is_ascii_digit())&&!p[3].is_empty()&&p[3].len()<=8&&p[3].bytes().all(|b|b.is_ascii_digit())
}
#[derive(Serialize)]pub struct Page{url:String,html:String}
#[tauri::command]
pub async fn fetch_legal_source(url:String)->R<Page>{
 let u=allowed(&url)?;
 let client=reqwest::Client::builder().redirect(reqwest::redirect::Policy::none()).timeout(Duration::from_secs(30)).connect_timeout(Duration::from_secs(10)).user_agent("FP360/0.28 (consulta de normativa oficial)").build().map_err(|_|"No se pudo preparar la consulta normativa.")?;
 let mut response=client.get(u).header("Accept","text/html").send().await.map_err(|_|"No se pudo contactar con la fuente oficial.")?;
 if !response.status().is_success(){return Err(format!("Fuente oficial: HTTP {}.",response.status().as_u16()))}
 if !response.headers().get(reqwest::header::CONTENT_TYPE).and_then(|v|v.to_str().ok()).unwrap_or("").contains("text/html"){return Err("La fuente no devolvió HTML; revisa el documento oficial manualmente.".into())}
 if response.content_length().is_some_and(|n|n>LIMIT as u64){return Err("Documento oficial demasiado grande.".into())}
 let mut bytes=Vec::new();while let Some(chunk)=response.chunk().await.map_err(|_|"No se pudo leer la fuente oficial.")?{if bytes.len()+chunk.len()>LIMIT{return Err("Documento oficial demasiado grande.".into())}bytes.extend_from_slice(&chunk);}
 let html=String::from_utf8_lossy(&bytes).into_owned();
 if html.trim().len()<200{return Err("Respuesta oficial vacía o incompleta.".into())}
 Ok(Page{url,html})
}
#[cfg(test)]mod tests{
 use super::*;
 #[test]fn allowlist(){
  assert!(allowed("https://www.boe.es/buscar/act.php?id=BOE-A-2023-16889").is_ok());
  assert!(allowed("https://www.gobiernodecanarias.org/boc/2025/249/4298.html").is_ok());
  assert!(allowed("https://www.gobiernodecanarias.org/educacion/web/formacion_profesional/evaluacion/").is_ok());
  for bad in ["http://www.boe.es/buscar/act.php?id=BOE-A-2023-16889","https://www.boe.es.evil.org/buscar/act.php?id=BOE-A-2023-16889","https://www.boe.es/buscar/act.php?id=BOE-A-2023-16889&p=20230101","https://www.boe.es@evil.org/","https://127.0.0.1/","https://www.gobiernodecanarias.org/other"]{assert!(allowed(bad).is_err(),"{bad}");}
 }
}
