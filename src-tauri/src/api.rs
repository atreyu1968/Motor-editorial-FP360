use serde_json::{Value,json};
use std::time::Duration;

type R<T>=Result<T,String>;
const MAX_RESPONSE:usize=4*1024*1024;
const SYSTEM:&str="Eres un asistente editorial educativo. Devuelve exclusivamente un objeto JSON conforme al contrato solicitado. No inventes normativa ni fuentes, no ejecutes código ni herramientas, y no incluyas datos personales. Si faltan datos, devuelve un objeto JSON con campo error y explicación. La revisión docente es obligatoria.";
fn model_ok(s:&str)->bool{
 !s.is_empty()&&s.len()<=100&&s.chars().all(|c|c.is_ascii_alphanumeric()||matches!(c,'-'|'_'|'.'))&&!s.starts_with('.')
}
fn request_spec(provider:&str,model:&str,prompt:&str,max_tokens:u32)->R<(String,Value)>{
 if !model_ok(model){return Err("Identificador de modelo no válido. Usa el ID exacto sin rutas.".into())}
 if !(256..=32768).contains(&max_tokens){return Err("Límite de salida: 256–32768 tokens.".into())}
 if prompt.trim().is_empty()||prompt.len()>256*1024{return Err("Prompt vacío o superior a 256 KiB.".into())}
 let messages=json!([{"role":"system","content":SYSTEM},{"role":"user","content":prompt}]);
 match provider{
  "OpenAI"=>Ok(("https://api.openai.com/v1/chat/completions".into(),json!({"model":model,"messages":messages,"max_completion_tokens":max_tokens,"store":false,"response_format":{"type":"json_object"}}))),
  "DeepSeek"=>Ok(("https://api.deepseek.com/chat/completions".into(),json!({"model":model,"messages":messages,"max_tokens":max_tokens,"response_format":{"type":"json_object"}}))),
  "Qwen"=>Ok(("https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions".into(),json!({"model":model,"messages":messages,"max_tokens":max_tokens,"enable_thinking":false,"response_format":{"type":"json_object"}}))),
  "Kimi"=>Ok(("https://api.moonshot.ai/v1/chat/completions".into(),json!({"model":model,"messages":messages,"max_completion_tokens":max_tokens,"response_format":{"type":"json_object"}}))),
  "Anthropic"=>Ok(("https://api.anthropic.com/v1/messages".into(),json!({"model":model,"system":SYSTEM,"messages":[{"role":"user","content":prompt}],"max_tokens":max_tokens}))),
  "Gemini"=>Ok((format!("https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"),json!({"systemInstruction":{"parts":[{"text":SYSTEM}]},"contents":[{"role":"user","parts":[{"text":prompt}]}],"generationConfig":{"maxOutputTokens":max_tokens,"responseMimeType":"application/json","candidateCount":1}}))),
  _=>Err("Proveedor no admitido.".into())
 }
}
fn extract(provider:&str,v:&Value)->R<Value>{
 let (content,input,output,total)=if provider=="Anthropic"{
  if v["stop_reason"]!="end_turn"{return Err("Claude devolvió una respuesta incompleta o bloqueada. Revisa el modelo y los tokens.".into())}
  let parts=v["content"].as_array().ok_or("Claude no devolvió contenido.")?;
  let content=parts.iter().filter(|p|p["type"]=="text").filter_map(|p|p["text"].as_str()).collect::<Vec<_>>().join("");
  let u=&v["usage"];
  let input=u["input_tokens"].as_u64().and_then(|n|n.checked_add(u["cache_creation_input_tokens"].as_u64().unwrap_or(0))).and_then(|n|n.checked_add(u["cache_read_input_tokens"].as_u64().unwrap_or(0)));
  let output=u["output_tokens"].as_u64();
  let total=input.zip(output).and_then(|(i,o)|i.checked_add(o));
  // Cached tokens have different prices. Keep counts but mark cost incomplete.
  (content,input,output,total)
 }else if provider=="Gemini"{
  let c=v.pointer("/candidates/0").ok_or("Gemini no devolvió candidato.")?;
  if c["finishReason"]!="STOP"{return Err("Respuesta incompleta o bloqueada. Revisa modelo y límite de tokens.".into())}
  let parts=c.pointer("/content/parts").and_then(Value::as_array).ok_or("No hay contenido de texto.")?;
  let content=parts.iter().filter(|p|p["thought"]!=true).filter_map(|p|p["text"].as_str()).collect::<Vec<_>>().join("");
  let u=&v["usageMetadata"];(content,u["promptTokenCount"].as_u64(),u["candidatesTokenCount"].as_u64(),u["totalTokenCount"].as_u64())
 }else{
  let c=v.pointer("/choices/0").ok_or("El proveedor no devolvió una respuesta.")?;
  if c["finish_reason"]!="stop"{return Err("Respuesta incompleta o bloqueada. Revisa modelo y límite de tokens.".into())}
  let content=c.pointer("/message/content").and_then(Value::as_str).ok_or("No hay contenido de texto.")?.to_owned();
  let u=&v["usage"];(content,u["prompt_tokens"].as_u64(),u["completion_tokens"].as_u64(),u["total_tokens"].as_u64())
 };
 if content.trim().is_empty()||content.len()>2*1024*1024{return Err("Contenido vacío o demasiado grande.".into())}
 let parsed:Value=serde_json::from_str(&content).map_err(|_|"Respuesta no válida como JSON; no se ha importado.")?;
 if !parsed.is_object(){return Err("La respuesta debe ser un objeto JSON.".into())}
 Ok(json!({"text":content,"inputTokens":input,"outputTokens":output,"totalTokens":total,"specialPricing":(provider=="Anthropic"&&(v["usage"]["cache_creation_input_tokens"].as_u64().unwrap_or(0)>0||v["usage"]["cache_read_input_tokens"].as_u64().unwrap_or(0)>0))||(["Qwen","Kimi"].contains(&provider)&&["/usage/cached_tokens","/usage/prompt_tokens_details/cached_tokens","/usage/prompt_tokens_details/cache_write_tokens","/usage/prompt_tokens_details/cache_creation_input_tokens"].iter().any(|p|v.pointer(p).and_then(Value::as_u64).unwrap_or(0)>0))}))
}
#[tauri::command]
pub async fn api_generate(app:tauri::AppHandle,provider:String,model:String,prompt:String,api_key:String,max_tokens:u32)->R<Value>{
 let (url,body)=request_spec(&provider,&model,&prompt,max_tokens)?;
 let api_key=super::credentials::resolve(&app,&provider,&model,api_key)?;
 if api_key.is_empty()||api_key.len()>4096||!api_key.bytes().all(|b|b.is_ascii_graphic()){return Err("Clave API no válida.".into())}
 // No redirections, custom endpoints, automatic retries or logging; saved credentials resolve only in Rust.
 let client=reqwest::Client::builder().https_only(true).redirect(reqwest::redirect::Policy::none())
  .connect_timeout(Duration::from_secs(15)).timeout(Duration::from_secs(150)).build().map_err(|_|"No se pudo preparar la conexión HTTPS.")?;
 let req=client.post(url).json(&body);
 let req=if provider=="Anthropic"{let mut h=reqwest::header::HeaderValue::from_str(&api_key).map_err(|_|"Clave inválida.")?;h.set_sensitive(true);req.header("x-api-key",h).header("anthropic-version","2023-06-01")}else if provider=="Gemini"{let mut h=reqwest::header::HeaderValue::from_str(&api_key).map_err(|_|"Clave inválida.")?;h.set_sensitive(true);req.header("x-goog-api-key",h)}else{req.bearer_auth(&api_key)};
 let mut res=req.send().await.map_err(|_|"Error de conexión o tiempo agotado. Consulta la cuenta del proveedor antes de repetir: puede haber consumo.")?;
 let status=res.status();
 if !status.is_success(){return Err(match status.as_u16(){401|403=>"Credenciales, permisos o acceso al modelo rechazados.".into(),429=>"Límite de cuota o de peticiones alcanzado.".into(),400|404=>format!("HTTP {}: comprueba el identificador de modelo y su compatibilidad con JSON.",status.as_u16()),_=>format!("Proveedor devolvió HTTP {}. No se reintenta automáticamente.",status.as_u16())})}
 if res.content_length().is_some_and(|n|n>MAX_RESPONSE as u64){return Err("Respuesta demasiado grande.".into())}
 let mut bytes=Vec::new();
 while let Some(chunk)=res.chunk().await.map_err(|_|"Respuesta interrumpida.")?{
  if bytes.len()+chunk.len()>MAX_RESPONSE{return Err("Respuesta demasiado grande.".into())}
  bytes.extend_from_slice(&chunk);
 }
 let v:Value=serde_json::from_slice(&bytes).map_err(|_|"Respuesta del proveedor no válida.")?;
 extract(&provider,&v)
}
#[cfg(test)]
mod tests{
 use super::*;
 #[test]fn fixed_endpoints_and_limits(){
  let (url,b)=request_spec("OpenAI","model-1","JSON",2048).unwrap();assert_eq!(url,"https://api.openai.com/v1/chat/completions");assert_eq!(b["store"],false);assert_eq!(b["max_completion_tokens"],2048);
  assert!(request_spec("Gemini","../secret","JSON",2048).is_err());
  assert!(request_spec("other","m","JSON",2048).is_err());
  assert!(request_spec("DeepSeek","m","JSON",0).is_err());
  let (url,b)=request_spec("Gemini","model-1","JSON",1024).unwrap();assert!(url.ends_with("/model-1:generateContent"));assert_eq!(b["generationConfig"]["responseMimeType"],"application/json");
  assert_eq!(request_spec("DeepSeek","m","JSON",1024).unwrap().1["max_tokens"],1024);
 }
 #[test]fn qwen_and_kimi_requests_and_usage(){
  let (url,b)=request_spec("Qwen","qwen-fixture","JSON",2048).unwrap();
  assert_eq!(url,"https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions");assert_eq!(b["enable_thinking"],false);assert_eq!(b["max_tokens"],2048);assert_eq!(b["response_format"]["type"],"json_object");
  let (url,b)=request_spec("Kimi","kimi-fixture","JSON",2048).unwrap();
  assert_eq!(url,"https://api.moonshot.ai/v1/chat/completions");assert_eq!(b["max_completion_tokens"],2048);assert_eq!(b["response_format"]["type"],"json_object");assert!(b.get("enable_thinking").is_none());
  for provider in ["Qwen","Kimi"]{
   let mut v=json!({"choices":[{"finish_reason":"stop","message":{"content":"{\"ok\":true}","reasoning_content":"not output"}}],"usage":{"prompt_tokens":50,"completion_tokens":20,"total_tokens":70}});
   let r=extract(provider,&v).unwrap();assert_eq!(r["totalTokens"],70);assert_eq!(r["specialPricing"],false);assert_eq!(r["text"],"{\"ok\":true}");
   v["usage"]["prompt_tokens_details"]=json!({"cached_tokens":30,"cache_write_tokens":5});assert_eq!(extract(provider,&v).unwrap()["specialPricing"],true);
   v["choices"][0]["finish_reason"]=json!("length");assert!(extract(provider,&v).is_err());
  }
 }
 #[test]fn anthropic_messages_and_usage(){
  let (url,b)=request_spec("Anthropic","claude-fixture","JSON",2048).unwrap();
  assert_eq!(url,"https://api.anthropic.com/v1/messages");assert_eq!(b["system"],SYSTEM);assert_eq!(b["max_tokens"],2048);assert_eq!(b["messages"][0]["role"],"user");assert!(b.get("response_format").is_none());
  let mut v=json!({"stop_reason":"end_turn","content":[{"type":"thinking","thinking":"hidden"},{"type":"text","text":"{\"ok\":true}"}],"usage":{"input_tokens":20,"output_tokens":10,"cache_read_input_tokens":40}});
  let out=extract("Anthropic",&v).unwrap();assert_eq!(out["inputTokens"],60);assert_eq!(out["totalTokens"],70);assert_eq!(out["specialPricing"],true);
  v["usage"]["cache_read_input_tokens"]=json!(0);assert_eq!(extract("Anthropic",&v).unwrap()["specialPricing"],false);
  v["stop_reason"]=json!("max_tokens");assert!(extract("Anthropic",&v).is_err());
  v["stop_reason"]=json!("end_turn");v["content"][1]["text"]=json!("Not JSON");assert!(extract("Anthropic",&v).is_err());
 }
 #[test]fn extracts_and_rejects_truncation(){
  let v=json!({"choices":[{"finish_reason":"stop","message":{"content":"{\"title\":\"Ejemplo\"}"}}],"usage":{"prompt_tokens":12,"completion_tokens":9,"total_tokens":21}});
  assert_eq!(extract("OpenAI",&v).unwrap()["totalTokens"],21);
  let mut bad=v.clone();bad["choices"][0]["finish_reason"]=json!("length");assert!(extract("DeepSeek",&bad).is_err());
  bad=v.clone();bad["choices"][0]["message"]["content"]=json!("not JSON");assert!(extract("OpenAI",&bad).is_err());
  let g=json!({"candidates":[{"finishReason":"STOP","content":{"parts":[{"thought":true,"text":"hidden"},{"text":"{\"ok\":true}"}]}}],"usageMetadata":{"totalTokenCount":50}});
  assert_eq!(extract("Gemini",&g).unwrap()["text"],"{\"ok\":true}");
 }
}
