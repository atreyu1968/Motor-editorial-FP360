import JSZip from 'jszip';

export const SCHEMA='fp360.practice.v1';
export const MAX_LEARNING_ACTIVITIES=200;
export const MAX_LEARNING_BYTES=2*1024*1024;
export const SCORM_STATE_LIMIT=4096;
export function validatePractice(d){
 const fail=(p,m)=>{throw Error(p+': '+m)};
 const obj=(v,p,keys)=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==keys.length||keys.some(k=>!Object.hasOwn(v,k)))fail(p,'campos no válidos')};
 const str=(v,p,max,empty=false)=>{if(typeof v!=='string'||(!empty&&!v.trim())||v.length>max||/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(v))fail(p,'texto no válido')};
 obj(d,'práctica',['schema','module','unit','title','intro','criteria','questions']);
 if(d.schema!==SCHEMA)fail('schema','versión no admitida');
 for(const k of ['module','unit','title'])str(d[k],k,250);
 str(d.intro,'intro',6000);
 if(!Array.isArray(d.criteria)||d.criteria.length>120)fail('criteria','máximo 120 criterios');
 const ids=new Set();
 for(const c of d.criteria){obj(c,'CE',['id','text']);str(c.id,'CE.id',50);str(c.text,'CE.text',3000);if(ids.has(c.id))fail('CE','duplicado');ids.add(c.id)}
 if(!Array.isArray(d.questions)||d.questions.length<1||d.questions.length>MAX_LEARNING_ACTIVITIES)fail('questions','de 1 a 200 actividades');
 const qids=new Set();
 for(const q of d.questions){
  const k=q?.kind;
  const fields=['id','kind','prompt','criteria','hint','feedback'];
  if(k==='choice')fields.push('options','correct');else if(k==='number')fields.push('answer','tolerance','unit');else if(k==='simulation')fields.push('fields');else fail('question','tipo no admitido');
  obj(q,'question',fields);str(q.id,'id',50);if(!/^[A-Za-z0-9_-]+$/.test(q.id)||qids.has(q.id))fail('id','identificador inválido o repetido');qids.add(q.id);
  str(q.prompt,'prompt',5000);str(q.hint,'hint',1500,true);str(q.feedback,'feedback',2000);
  if(!Array.isArray(q.criteria)||q.criteria.length>120||new Set(q.criteria).size!==q.criteria.length||q.criteria.some(id=>!ids.has(id)))fail('criteria','referencia desconocida o duplicada');
  if(k==='choice'){
   if(!Array.isArray(q.options)||q.options.length<2||q.options.length>6)fail('options','de 2 a 6 opciones');
   q.options.forEach(x=>str(x,'option',1000));if(new Set(q.options.map(x=>x.trim().toLowerCase())).size!==q.options.length)fail('options','opciones duplicadas');
   if(!Number.isInteger(q.correct)||q.correct<0||q.correct>=q.options.length)fail('correct','índice incorrecto');
  }else if(k==='simulation'){
   if(!Array.isArray(q.fields)||q.fields.length<2||q.fields.length>12)fail('fields','de 2 a 12 campos');
   const labels=new Set();
   for(const f of q.fields){
    if(f.kind==='choice'){obj(f,'campo',['kind','label','options','correct']);if(!Array.isArray(f.options)||f.options.length<2||f.options.length>6)fail('fields','opciones insuficientes');f.options.forEach(o=>str(o,'opción',1000));if(new Set(f.options.map(o=>o.trim().toLowerCase())).size!==f.options.length||!Number.isInteger(f.correct)||f.correct<0||f.correct>=f.options.length)fail('fields','opciones o respuesta inválidas');}
    else{obj(f,'campo',['label','answer','tolerance','unit']);str(f.unit,'unit',80,true);if(typeof f.answer!=='number'||!Number.isFinite(f.answer)||Math.abs(f.answer)>1e12||typeof f.tolerance!=='number'||!Number.isFinite(f.tolerance)||f.tolerance<0||f.tolerance>1e12)fail('fields','valor o tolerancia no válidos');}
    str(f.label,'label',250);if(labels.has(f.label.trim().toLowerCase()))fail('fields','etiquetas repetidas');labels.add(f.label.trim().toLowerCase());
   }
  }else{
   if(typeof q.answer!=='number'||!Number.isFinite(q.answer)||Math.abs(q.answer)>1e12||typeof q.tolerance!=='number'||!Number.isFinite(q.tolerance)||q.tolerance<0||q.tolerance>1e12)fail('answer/tolerance','valores numéricos no válidos');
   str(q.unit,'unidad de medida',80,true);
  }
 }
 if(new TextEncoder().encode(JSON.stringify(d)).length>MAX_LEARNING_BYTES)fail('práctica','máximo 2 MiB');
 return d;
}
export function parsePractice(s){
 if(typeof s!=='string'||s.length>4*1024*1024||new TextEncoder().encode(s).length>4*1024*1024)throw Error('Entrada demasiado grande');
 const t=s.trim(),f=t.match(/^\x60\x60\x60(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n\x60\x60\x60$/i);
 return validatePractice(JSON.parse(f?f[1]:t));
}
// This factory is serialized into the self-contained learner resource.
export function rules(){
 function number(s){
  if(typeof s!=='string'||s.length>40||!/^[-+]?(?:\d+(?:[.,]\d{1,2})?|[.,]\d{1,2})$/.test(s.trim()))return null;
  const v=Number(s.trim().replace(',','.'));return Number.isFinite(v)&&Math.abs(v)<=1e12?v:null;
 }
 function valid(q,v){return v===null||(q.kind==='choice'?Number.isInteger(v)&&v>=0&&v<q.options.length:q.kind==='simulation'?Array.isArray(v)&&v.length===q.fields.length&&v.every((x,j)=>x===null||(q.fields[j].kind==='choice'?Number.isInteger(x)&&x>=0&&x<q.fields[j].options.length:number(x)!==null)):typeof v==='string'&&number(v)!==null)}
 function score(questions,answers){
  let correct=0,answered=0;const items=[];
  for(let i=0;i<questions.length;i++){
   const q=questions[i],v=answers[i],done=v!==null&&valid(q,v)&&(q.kind!=='simulation'||v.every(x=>x!==null)),within=(value,f)=>Math.abs(number(value)-f.answer)<=f.tolerance+Number.EPSILON*Math.max(1,Math.abs(f.answer))*4,ok=done&&(q.kind==='choice'?v===q.correct:q.kind==='simulation'?q.fields.every((f,j)=>f.kind==='choice'?v[j]===f.correct:within(v[j],f)):within(v,q));
   if(done)answered++;if(ok)correct++;items.push({done,ok});
  }
  return {correct,answered,total:questions.length,percent:Math.round(10000*correct/questions.length)/100,items};
 }
 function validateState(s,questions,pid){
  if(!s||s.v!==1||s.p!==pid||Object.keys(s).length!==4||!Array.isArray(s.a)||s.a.length!==questions.length||s.a.some((v,i)=>!valid(questions[i],v))||typeof s.done!=='boolean'||(s.done&&score(questions,s.a).answered!==questions.length))throw Error('Estado incompatible o dañado');
  return {v:1,p:pid,a:[...s.a],done:s.done};
 }
 return {number,valid,score,validateState};
}
const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
const jsonScript=x=>JSON.stringify(x).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
function graphic(img,alt){
 if(!img)return '';
 if(!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(img.data))throw Error('Imagen preparada no válida');
 return '<img class="band" src="'+img.data+'" alt="'+esc(alt)+'">';
}
function learnerRuntime(doc,pid,scorm,R){
 'use strict';
 const $=id=>document.getElementById(id);
 const fresh=()=>({v:1,p:pid,a:doc.questions.map(()=>null),done:false});
 let state=fresh(),api=null,learner='',verified='',closed=false,blocked=false,initialized=false,dirty=false,evidenceOnly=false;
 const localKey='fp360.practice.'+pid;
 const canonical=()=>JSON.stringify({schema:'fp360.practice.backup.v1',package:pid,mode:scorm?'scorm12':'html',learner,state});
 function message(s,bad=false){$('status').textContent=s;$('status').classList.toggle('bad',bad)}
 function findApi(){
  function scan(w){for(let i=0;w&&i<20;i++){try{if(w.API)return w.API;if(w.parent===w)break;w=w.parent}catch(e){break}}return null}
  return scan(window)||(()=>{try{return scan(window.opener)}catch(e){return null}})();
 }
 const yes=v=>String(v)==='true';
 function call(name,...args){if(!api||typeof api[name]!=='function')throw Error('API SCORM incompleta: '+name);return api[name](...args)}
 function get(name){
  const v=String(call('LMSGetValue',name)??'');
  if(typeof api.LMSGetLastError==='function'&&String(api.LMSGetLastError())!=='0')throw Error('No se pudo leer '+name);
  return v;
 }
 function set(name,v){if(!yes(call('LMSSetValue',name,String(v))))throw Error('LMS rechazó '+name)}
 function persist(){
  if(blocked||closed)return false;
  try{
   if(scorm){
    if(!initialized)throw Error('No hay sesión LMS inicializada');
    const data=JSON.stringify(state);if(data.length>4096)throw Error('Estado excede 4096 caracteres');
    set('cmi.suspend_data',data);set('cmi.core.exit','suspend');
    if(!state.done)set('cmi.core.lesson_status','incomplete');
    if(!yes(call('LMSCommit','')))throw Error('LMSCommit rechazado');
   }else localStorage.setItem(localKey,JSON.stringify(state));
   dirty=false;return true;
  }catch(e){dirty=true;message('Guardado no confirmado: '+e.message+'. Conserva una copia JSON.',true);return false}
 }
 function init(){
  try{
   if(scorm){
    api=findApi();if(!api||!yes(call('LMSInitialize','')))throw Error('No se ha podido iniciar SCORM en el LMS');
    initialized=true;learner=get('cmi.core.student_id');if(!learner)throw Error('El LMS no proporciona identificador del intento/estudiante');
    const status=get('cmi.core.lesson_status'),raw=get('cmi.suspend_data');
    if(raw)state=R.validateState(JSON.parse(raw),doc.questions,pid);
    if(['completed','passed','failed'].includes(status)){
     if(!raw||!state.done)throw Error('Estado completado sin una evidencia coherente; consulta al docente');
     state.done=true;
    }else if(state.done)throw Error('Estado de finalización inconsistente; consulta al docente');
   }else{
    try{const raw=localStorage.getItem(localKey);if(raw)state=R.validateState(JSON.parse(raw),doc.questions,pid)}
    catch(e){if(e.name==='SecurityError'||e.name==='QuotaExceededError'){dirty=true;message('Almacenamiento local no disponible. Trabaja con copias JSON.',true)}else{blocked=true;message('No se pudo recuperar el progreso local: '+e.message+'. Importa una copia válida para recuperar la práctica.',true)}}
   }
  }catch(e){blocked=true;message('Actividad bloqueada: '+e.message+'. No se sobrescribirá el estado existente.',true)}
 }
 function el(tag,text){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e}
 function refresh(){
  const score=R.score(doc.questions,state.a);$('progress').textContent=score.answered+' de '+score.total+' respondidas';
  $('score').textContent='Aciertos actuales: '+score.correct+' / '+score.total+' ('+score.percent+' %). Resultado formativo.';
  $('close').disabled=blocked||closed||verified!==canonical();
  $('download').disabled=closed||(blocked&&scorm&&!evidenceOnly);$('verify').disabled=closed||(blocked&&scorm&&!evidenceOnly);
  $('restore').disabled=closed||state.done||scorm;
  $('complete').disabled=blocked||closed||state.done||score.answered!==score.total||verified!==canonical();
  $('verifyStatus').textContent=verified===canonical()?'Copia actual verificada.':'Copia pendiente o desactualizada.';
  $('questions').querySelectorAll('input,select,button').forEach(e=>e.disabled=blocked||closed||state.done);
 }
 function change(i,v){
  if(blocked||closed||state.done)return;
  state.a[i]=R.valid(doc.questions[i],v)?v:null;verified='';dirty=true;
  const saved=persist();if(saved)message('Progreso guardado. Descarga una nueva copia antes de salir.');
  refresh();
 }
 function render(){
  const root=$('questions');root.replaceChildren();
  doc.questions.forEach((q,i)=>{
   const card=el('section');card.className='card';card.append(el('h2','Actividad '+(i+1)),el('p',q.prompt));
   if(q.criteria.length)card.append(el('p','CE declarados: '+q.criteria.join(', ')));
   if(q.kind==='choice'){
    const fs=el('fieldset');fs.append(el('legend','Selecciona una respuesta'));
    q.options.forEach((o,j)=>{const label=el('label'),input=el('input');input.type='radio';input.name='q'+i;input.checked=state.a[i]===j;input.addEventListener('change',()=>change(i,j));label.append(input,document.createTextNode(' '+o));fs.append(label)});
    card.append(fs);
   }else if(q.kind==='simulation'){
    const values=Array.isArray(state.a[i])?[...state.a[i]]:q.fields.map(()=>null);
    const fs=el('fieldset');fs.append(el('legend','Simulador de documento o procedimiento'));
    q.fields.forEach((f,j)=>{const label=el('label',f.label+(f.unit?' ('+f.unit+')':'')),input=el(f.kind==='choice'?'select':'input');if(f.kind==='choice'){const empty=el('option','Selecciona…');empty.value='';input.append(empty);f.options.forEach((o,k)=>{const opt=el('option',o);opt.value=String(k);input.append(opt);});input.value=values[j]??'';input.onchange=()=>{values[j]=input.value===''?null:Number(input.value);change(i,[...values]);};}else{input.type='text';input.inputMode='decimal';input.title='Máximo dos decimales; coma o punto';input.addEventListener('input',()=>{input.value=input.value.replace(/\./g,',');});input.maxLength=40;input.value=values[j]??'';input.oninput=()=>{values[j]=R.number(input.value)===null?null:input.value;change(i,[...values]);};}label.append(input);fs.append(label);});card.append(fs);
   }else{
    const label=el('label','Respuesta numérica'+(q.unit?' ('+q.unit+')':'')+'. Máximo dos decimales; usa coma o punto, sin separadores de miles. '),input=el('input');input.type='text';input.inputMode='decimal';input.title='Máximo dos decimales; coma o punto';input.addEventListener('input',()=>{input.value=input.value.replace(/\./g,',');});input.maxLength=40;input.value=state.a[i]??'';
    input.addEventListener('input',()=>{const v=input.value;change(i,R.number(v)!==null?v:null);input.setAttribute('aria-invalid',String(v!==''&&R.number(v)===null))});label.append(input);card.append(label);
   }
   const hint=el('details');hint.append(el('summary','Pista'),el('p',q.hint||'Revisa los conceptos de la unidad.'));card.append(hint);
   const button=el('button','Comprobar respuesta'),feedback=el('p');feedback.setAttribute('role','status');
   button.onclick=()=>{const s=R.score(doc.questions,state.a).items[i];feedback.textContent=!s.done?'Introduce una respuesta válida.':(s.ok?'Correcto. ':'Revisa la respuesta. ')+q.feedback};
   card.append(button,feedback);root.append(card);
  });refresh();
 }
 function download(){
  if(closed||(blocked&&scorm&&!evidenceOnly))return;
  const data=canonical(),url=URL.createObjectURL(new Blob([data],{type:'application/json'})),a=el('a');
  a.href=url;a.download='FP360_copia_practica.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
  message('Selecciona el archivo JSON descargado para verificar la copia actual.');
 }
 function decodeBackup(raw){
  const b=JSON.parse(raw);
  if(!b||b.schema!=='fp360.practice.backup.v1'||b.package!==pid||b.mode!==(scorm?'scorm12':'html')||b.learner!==learner||Object.keys(b).length!==5)throw Error('Copia de otro recurso, modo o estudiante');
  return R.validateState(b.state,doc.questions,pid);
 }
 $('download').onclick=download;
 $('verify').onclick=()=>$('verifyFile').click();
 $('verifyFile').onchange=async()=>{
  const f=$('verifyFile').files[0];$('verifyFile').value='';if(!f||closed||(blocked&&scorm&&!evidenceOnly))return;
  try{if(f.size>100000)throw Error('Copia demasiado grande');const raw=await f.text(),s=decodeBackup(raw);if(JSON.stringify(s)!==JSON.stringify(state))throw Error('Copia no coincide con el progreso actual');verified=canonical();message('Copia descargada y verificada.')}
  catch(e){verified='';message('Verificación fallida: '+e.message,true)}refresh();
 };
 $('restore').onclick=()=>$('restoreFile').click();
 $('restoreFile').onchange=async()=>{
  const f=$('restoreFile').files[0];$('restoreFile').value='';if(!f||scorm||state.done||closed)return;
  try{if(f.size>100000)throw Error('Copia demasiado grande');const s=decodeBackup(await f.text());if(state.done||closed)throw Error('Actividad ya finalizada');if(!confirm('¿Sustituir el progreso local por esta copia?'))return;
   state=s;blocked=false;verified='';dirty=true;const ok=persist();render();if(ok)message('Progreso recuperado. Verifica una nueva copia antes de salir.');
  }catch(e){message('No se restauró la copia: '+e.message,true)}
 };
 $('complete').onclick=()=>{
  if(blocked||closed||state.done||verified!==canonical())return;
  const s=R.score(doc.questions,state.a);if(s.answered!==s.total)return;
  if(!confirm('¿Finalizar la práctica formativa? No podrás modificar las respuestas. Deberás descargar y verificar otra copia del estado final.'))return;
  const previous=state;state={...state,done:true};verified='';
  try{
   if(scorm){
    set('cmi.core.score.min','0');set('cmi.core.score.max','100');set('cmi.core.score.raw',s.percent);
    set('cmi.suspend_data',JSON.stringify(state));set('cmi.core.lesson_status','completed');set('cmi.core.exit','suspend');
    if(!yes(call('LMSCommit','')))throw Error('Finalización LMS no confirmada');
   }else{
    try{localStorage.setItem(localKey,JSON.stringify(state))}catch(e){dirty=true;message('Finalizada en memoria: conserva y verifica la copia final. No se pudo guardar localmente.',true);render();return}
   }
   dirty=false;message('Práctica finalizada. Descarga y verifica la copia final antes de salir.');
  }catch(e){
   if(scorm){blocked=true;evidenceOnly=true;message('Finalización no confirmada. No modifiques el intento; conserva evidencias y avisa al docente: '+e.message,true)}
   else{state=previous;dirty=true;message('No se ha podido guardar la finalización: '+e.message,true)}
  }render();
 };
 $('close').onclick=()=>{
  if(blocked||closed||verified!==canonical())return;
  if(!persist()&&scorm){refresh();return}
  if(scorm){try{if(!yes(call('LMSFinish','')))throw Error('LMSFinish rechazado');initialized=false}catch(e){message('Cierre no confirmado: '+e.message,true);return}}
  closed=true;message('Actividad cerrada. Puedes cerrar esta pestaña o utilizar el botón de salida de Moodle.');refresh();
 };
 window.addEventListener('beforeunload',e=>{if(!closed&&(verified!==canonical()||dirty)){e.preventDefault();e.returnValue=''}});
 window.addEventListener('pagehide',()=>{if(!closed&&!blocked){persist();if(scorm&&initialized){try{call('LMSFinish','');initialized=false}catch(e){}}}});
 init();render();
 if(!blocked&&!state.done){const ok=persist();if(ok)message('Progreso preparado. Las respuestas se guardarán conforme trabajes.')}
 if(!blocked&&state.done)message('Práctica finalizada. Solo lectura; descarga y verifica la copia para salir.');
}
export function buildHtml(doc,packageId,images={},options={}){
 validatePractice(doc);
 if(!/^[A-Za-z0-9_-]{1,100}$/.test(packageId))throw Error('Identificador de paquete no válido');
 const a=images.roles||{},draft=!!options.draft,scorm=!!options.scorm;
 if(!draft&&(!a.header||!a.footer))throw Error('Se requieren cabecera y pie activos.');
 if(scorm&&scormStateBound(doc.questions,packageId)>SCORM_STATE_LIMIT)throw Error('El estado SCORM supera 4096 caracteres; utiliza la exportación por bloques.');
 const css='*{box-sizing:border-box}body{margin:0;background:#edf2f5;color:#193548;font:16px/1.6 system-ui,Arial,sans-serif;overflow-wrap:anywhere}main{max-width:980px;margin:auto;padding:20px}header,footer{background:#103b62;color:white;padding:16px 24px}.band{display:block;width:100%;height:90px;object-fit:cover}h1,h2{line-height:1.25}h1{font-size:clamp(24px,4vw,36px)}h2{font-size:21px}.card{background:white;border:1px solid #cbd9df;border-radius:12px;padding:24px;margin:16px 0}.note{background:#e2f1f3;border-left:4px solid #008b98;padding:16px}.bad{background:#ffe5e5;color:#9b1c1c}button,input{font:inherit}button{background:#007f83;color:white;border:1px solid #007f83;border-radius:7px;padding:10px 15px;cursor:pointer;margin:4px}button:disabled{opacity:.55;cursor:not-allowed}input[type=text]{display:block;width:100%;max-width:400px;padding:10px;border:1px solid #819ba9;border-radius:5px}input[aria-invalid=true]{border:2px solid #b52d36}fieldset{border:1px solid #bdcbd3;padding:14px;min-width:0}fieldset label{display:block;padding:7px}button:focus-visible,input:focus-visible,summary:focus-visible{outline:3px solid #d6a43b;outline-offset:3px}p{white-space:pre-wrap}details{margin:12px 0}.bar{display:flex;flex-wrap:wrap;gap:6px}';
 const script='('+learnerRuntime.toString()+')('+jsonScript(doc)+','+jsonScript(packageId)+','+scorm+',('+rules.toString()+')());('+floatingCalculator.toString()+')('+JSON.stringify(options.calculator===true)+');';
 return '<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data: blob:; connect-src \'none\'; base-uri \'none\'; object-src \'none\'"><title>'+esc(doc.title)+'</title><style>'+css+'</style></head><body>'+graphic(a.header,'Cabecera del módulo')+'<header><div>FP360 · '+(draft?'BORRADOR PARA REVISIÓN · ':'REVISIÓN DOCENTE PENDIENTE · ')+'PRÁCTICA FORMATIVA</div><h1>'+esc(doc.title)+'</h1><p>'+esc(doc.module+' | '+doc.unit)+'</p></header><main><section class="card"><h2>Instrucciones</h2><p>'+esc(doc.intro)+'</p><p>Práctica de entrenamiento con respuestas visibles en el código. No es un examen seguro. '+(scorm?'El progreso se conserva en el LMS. La copia JSON puede incluir el identificador de estudiante y solo sirve como evidencia; no permite alterar el intento LMS.':'El progreso se guarda en este navegador; no uses un dispositivo compartido sin gestionar tus copias.')+'</p><p id="progress"></p><p id="score"></p></section><div id="questions"></div><section class="card"><h2>Guardar y salir</h2><p>Descarga y verifica la copia seleccionando el archivo real. Cualquier cambio invalida la verificación. Si finalizas, deberás verificar una nueva copia del estado final. El navegador o Moodle pueden permitir cierres externos; guarda siempre tu evidencia.</p><div class="bar"><button id="download">1. Descargar copia JSON</button><button id="verify">2. Verificar archivo descargado</button><button id="complete">Finalizar práctica</button><button id="close">3. Cerrar actividad</button><button id="restore">Recuperar copia (solo HTML)</button></div><input hidden type="file" id="verifyFile" accept=".json,application/json"><input hidden type="file" id="restoreFile" accept=".json,application/json"><p id="verifyStatus" aria-live="polite"></p><p id="status" class="note" role="status" aria-live="polite"></p></section></main>'+graphic(a.footer,'Pie del módulo')+'<footer>Motor Editorial FP360 · Uso formativo</footer><script>'+script+'</script></body></html>';
}
// Upper bound on serialized v1 state, including the worst JSON escaping of
// a 40-character numeric input. Keep the legacy single-SCO path when it fits.
export function scormStateBound(questions,pid){
 const worst='\u0000'.repeat(40);
 const value=q=>q.kind==='choice'?5:q.kind==='simulation'?q.fields.map(f=>f.kind==='choice'?5:worst):worst;
 return JSON.stringify({v:1,p:pid,a:questions.map(value),done:false}).length;
}
export function splitLearningScorm(doc,packageId){
 validatePractice(doc);
 if(!/^[A-Za-z0-9_-]{1,100}$/.test(packageId))throw Error('Identificador de paquete no válido');
 if(doc.questions.length<=30&&scormStateBound(doc.questions,packageId)<=SCORM_STATE_LIMIT)return [{id:packageId,doc,path:'index.html'}];
 const chunks=[];let current=[];
 // IDs are deterministic, with an explicit block suffix and room for up to 200 blocks.
 const blockId=i=>packageId.slice(0,92)+'_s'+String(i+1).padStart(3,'0');
 for(const q of doc.questions){
  if(current.length&&(current.length>=30||scormStateBound([...current,q],blockId(chunks.length))>SCORM_STATE_LIMIT)){chunks.push(current);current=[];}
  if(scormStateBound([q],blockId(chunks.length))>SCORM_STATE_LIMIT)throw Error('Actividad demasiado extensa para recuperación SCORM 1.2: '+q.id);
  current.push(q);
 }
 if(current.length)chunks.push(current);
 return chunks.map((questions,i)=>{const ids=new Set(questions.flatMap(q=>q.criteria));return {id:blockId(i),path:'bloque_'+String(i+1).padStart(3,'0')+'.html',doc:{...doc,title:doc.title.slice(0,215)+' · Bloque '+(i+1)+'/'+chunks.length,intro:('Bloque formativo '+(i+1)+' de '+chunks.length+'. Cada bloque conserva su propio progreso. Completa todos los bloques.\n'+doc.intro).slice(0,6000),criteria:doc.criteria.filter(c=>ids.has(c.id)),questions}};});
}
export async function generatePractice(doc,packageId,images={},options={}){
 const checkHtml=(d,id)=>{const html=buildHtml(d,id,images,options);if(new TextEncoder().encode(html).length>30*1024*1024)throw Error('HTML demasiado grande');return html;};
 if(!options.scorm)return {bytes:new TextEncoder().encode(checkHtml(doc,packageId)).buffer};
 const blocks=splitLearningScorm(doc,packageId),zip=new JSZip(),id='FP360_'+packageId;
 const items=blocks.map((b,i)=>'<item identifier="ITEM'+(blocks.length===1?'':i+1)+'" identifierref="RES'+(blocks.length===1?'':i+1)+'"><title>'+esc(b.doc.title)+'</title></item>').join('');
 const resources=blocks.map((b,i)=>'<resource identifier="RES'+(blocks.length===1?'':i+1)+'" type="webcontent" adlcp:scormtype="sco" href="'+b.path+'"><file href="'+b.path+'"/></resource>').join('');
 const manifest='<?xml version="1.0" encoding="UTF-8"?><manifest identifier="'+id+'" version="1.0" xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2" xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2"><metadata><schema>ADL SCORM</schema><schemaversion>1.2</schemaversion></metadata><organizations default="ORG"><organization identifier="ORG"><title>'+esc(doc.title)+'</title>'+items+'</organization></organizations><resources>'+resources+'</resources></manifest>';
 let total=0;zip.file('imsmanifest.xml',manifest);
 for(const b of blocks){const html=checkHtml(b.doc,b.id);total+=new TextEncoder().encode(html).length;if(total>96*1024*1024)throw Error('SCORM demasiado grande sin comprimir; reduce el tamaño de las imágenes o separa la unidad.');zip.file(b.path,html);}
 return {bytes:await zip.generateAsync({type:'arraybuffer',compression:'DEFLATE'}),blocks:blocks.length};
}


// Self-contained, four-operation calculator. No eval, clipboard or network.
export function floatingCalculator(enabled){
 if(!enabled)return;
 const root=document.createElement('aside'),toggle=document.createElement('button'),panel=document.createElement('section'),display=document.createElement('output');
 root.style.cssText='position:fixed;right:12px;bottom:12px;z-index:500;max-width:calc(100vw - 24px);';
 toggle.type='button';toggle.textContent='Calculadora';toggle.setAttribute('aria-expanded','false');
 panel.hidden=true;panel.style.cssText='background:#fff;color:#193548;border:2px solid #103b62;border-radius:12px;padding:8px;width:232px;box-shadow:0 6px 25px #0003;';
 display.style.cssText='display:block;text-align:right;font-size:1.35rem;overflow-wrap:anywhere;padding:8px;background:#edf2f5;border-radius:5px;';
 display.setAttribute('aria-live','polite');display.textContent='0';panel.append(display);
 const grid=document.createElement('div');grid.style.cssText='display:grid;grid-template-columns:repeat(4,1fr);gap:2px;';panel.append(grid);
 let entry='0',saved=null,op='',replace=false;
 const show=()=>{display.textContent=entry.replace('.',',');};
 const calculate=()=>{if(saved===null||!op)return;const b=Number(entry),n=op==='+'?saved+b:op==='−'?saved-b:op==='×'?saved*b:b===0?NaN:saved/b;entry=Number.isFinite(n)&&Math.abs(n)<=1e12?String(Number(n.toFixed(10))):'Error';saved=null;op='';replace=true;};
 const press=k=>{
  if(k==='C'){entry='0';saved=null;op='';replace=false;}
  else if(k==='⌫'){if(entry==='Error'||replace){entry='0';replace=false;}else entry=entry.slice(0,-1)||'0';}
  else if(k==='±'){if(entry!=='Error')entry=String(-Number(entry));}
  else if(k==='='){calculate();}
  else if(['+','−','×','÷'].includes(k)){if(entry==='Error')return;if(!replace)calculate();if(entry==='Error'){show();return;}saved=Number(entry);op=k;replace=true;}
  else{if(replace||entry==='Error'){entry='0';replace=false;}if(k===','){if(!entry.includes('.'))entry+='.';}else if(entry.length<16)entry=entry==='0'?k:entry+k;}
  show();
 };
 for(const k of ['C','⌫','±','÷','7','8','9','×','4','5','6','−','1','2','3','+','0',',','=']){const b=document.createElement('button');b.type='button';b.textContent=k;b.style.cssText='margin:0;padding:8px 3px;min-width:0';b.onclick=()=>press(k);grid.append(b);}
 const tip=document.createElement('small');tip.textContent='Redondea la respuesta final a dos decimales cuando proceda.';panel.append(tip);
 toggle.onclick=()=>{panel.hidden=!panel.hidden;toggle.setAttribute('aria-expanded',String(!panel.hidden));};root.append(toggle,panel);document.body.append(root);
 return {close(){panel.hidden=true;toggle.setAttribute('aria-expanded','false');},setLocked(v){root.hidden=!!v;if(v){panel.hidden=true;toggle.setAttribute('aria-expanded','false');}}};
}


// H5P content-only packages deliberately reuse libraries already installed in
// the teacher's Moodle. No executable files are copied from the supplied model.
async function h5pProfile(template,allowed){
 const bytes=template instanceof Uint8Array?template:new Uint8Array(template);
 if(bytes.length<4||bytes.length>20*1024*1024||bytes[0]!==80||bytes[1]!==75)throw Error('Selecciona un H5P de referencia exportado de Moodle (máximo 20 MiB).');
 const zip=await JSZip.loadAsync(bytes);
 const f=zip.file('h5p.json');
 if(!f||!Number.isInteger(f._data?.uncompressedSize)||f._data.uncompressedSize>64*1024)throw Error('Manifiesto H5P ausente o demasiado grande.');
 const m=JSON.parse(await f.async('string'));
 if(!allowed.includes(m.mainLibrary)||!Array.isArray(m.preloadedDependencies)||m.preloadedDependencies.length<1||m.preloadedDependencies.length>100)throw Error('La referencia debe ser un tipo H5P admitido.');
 const seen=new Set(),deps=m.preloadedDependencies.map(d=>{
  const n=String(d.machineName),a=Number(d.majorVersion),b=Number(d.minorVersion),key=n+' '+a+'.'+b;
  if(!/^[A-Za-z][A-Za-z0-9.]{0,80}$/.test(n)||!Number.isInteger(a)||a<0||a>100||!Number.isInteger(b)||b<0||b>100||seen.has(n))throw Error('Dependencias H5P no válidas o repetidas.');
  seen.add(n);return {machineName:n,majorVersion:a,minorVersion:b};
 });
 return {mainLibrary:m.mainLibrary,preloadedDependencies:deps,embedTypes:['iframe']};
}
export async function h5pSingleChoiceProfile(template){const p=await h5pProfile(template,['H5P.SingleChoiceSet']);if(!p.preloadedDependencies.some(d=>d.machineName==='H5P.SingleChoiceSet'&&d.majorVersion===1&&d.minorVersion===11))throw Error('Se requiere H5P.SingleChoiceSet 1.11.');return p;}
export async function generateH5pPractice(doc,template,{acknowledge=false}={}){
 validatePractice(doc);const profile=await h5pProfile(template,['H5P.SingleChoiceSet','H5P.QuestionSet']);
 if(profile.mainLibrary==='H5P.QuestionSet')return generateH5pQuestionSet(doc,profile,acknowledge);
 if(!profile.preloadedDependencies.some(d=>d.machineName==='H5P.SingleChoiceSet'&&d.majorVersion===1&&d.minorVersion===11))throw Error('Se requiere H5P.SingleChoiceSet 1.11.');
 const accepted=doc.questions.filter(q=>q.kind==='choice'&&q.options.length<=4);
 const excluded=doc.questions.filter(q=>!accepted.includes(q)).map(q=>({id:q.id,kind:q.kind,reason:q.kind==='choice'?'H5P Single Choice Set admite como máximo cuatro opciones.':'Esta modalidad requiere el motor FP360 o un tipo H5P diferente.'}));
 if(!accepted.length)throw Error('No hay preguntas compatibles de elección única con 2–4 opciones.');
 const issues=['Solo aprendizaje: H5P conserva sus propias reglas de intentos, puntuación y progreso. Las pistas y explicaciones individuales de FP360 no se trasladan en esta primera versión.','El paquete contiene solo contenido; requiere las dependencias ya instaladas en la plataforma de destino.','El banco original y las actividades excluidas permanecen intactos.'];
 if(!acknowledge)throw Error('Confirma las limitaciones de H5P y las '+excluded.length+' actividades excluidas.');
 const p=v=>'<p>'+esc(v).replace(/\r?\n/g,'<br>')+'</p>';
 const choices=accepted.map(q=>({question:p(q.prompt),answers:[p(q.options[q.correct]),...q.options.filter((_,i)=>i!==q.correct).map(p)]}));
 const manifest={...profile,title:doc.title.slice(0,200)+' · Repaso',language:'es',license:'U'};
 const content={choices,overallFeedback:{overallFeedback:[{from:0,to:100,feedback:'Revisa los contenidos y vuelve a practicar las veces que necesites.'}]},behaviour:{autoContinue:false,enableRetry:true,enableSolutionsButton:true,soundEffectsEnabled:false}};
 const zip=new JSZip();zip.file('h5p.json',JSON.stringify(manifest,null,2));zip.file('content/content.json',JSON.stringify(content,null,2));
 return {bytes:await zip.generateAsync({type:'arraybuffer',compression:'DEFLATE'}),count:accepted.length,excluded,issues};
}


// H5P Question Set 1.21 / MultiChoice 1.16 / Blanks 1.14.
// Versioned mappings; require a Moodle reference with the matching dependencies.
// Exact numeric fields only: never silently replace a numeric tolerance with string matching.
function h5pNumericAlternatives(answer,tolerance){
 if(tolerance!==0||Math.abs(answer)>1e12||Math.abs(Math.round(answer*100)/100-answer)>1e-10)return null;
 const n=Object.is(answer,-0)?0:answer,forms=new Set();
 for(let digits=0;digits<=2;digits++){const v=n.toFixed(digits);if(Number(v)===n){forms.add(v);forms.add(v.replace('.',','));}}
 return [...forms];
}
async function generateH5pQuestionSet(doc,profile,acknowledge){
 const has=(machineName,minorVersion)=>profile.preloadedDependencies.some(d=>d.machineName===machineName&&d.majorVersion===1&&d.minorVersion===minorVersion);
 if(!has('H5P.QuestionSet',21))throw Error('Se requiere H5P.QuestionSet 1.21.');
 const choice=has('H5P.MultiChoice',16),blanks=has('H5P.Blanks',14);
 if(!choice&&!blanks)throw Error('Incluye una pregunta MultiChoice 1.16 o Blanks 1.14 en el H5P de referencia.');
 const p=v=>'<p>'+esc(v).replace(/\r?\n/g,'<br>')+'</p>',questions=[],excluded=[];
 const feedback=v=>({overallFeedback:[{from:0,to:100,feedback:p(v)}]});
 const makeChoice=(prompt,options,correct,hint,explanation)=>({library:'H5P.MultiChoice 1.16',params:{question:p(prompt),answers:options.map((v,i)=>({text:p(v),correct:i===correct,tipsAndFeedback:{tip:hint?p(hint):'',chosenFeedback:p(i===correct?'Correcto. '+explanation:'Revisa la respuesta.'),notChosenFeedback:''}})),overallFeedback:feedback(explanation),behaviour:{enableRetry:true,enableSolutionsButton:true,enableCheckButton:true,type:'single',singlePoint:true,randomAnswers:true,showScorePoints:false}},metadata:{contentType:'Multiple Choice',license:'U',title:'Elección única'}});
 const makeNumber=(prompt,alternatives,unit,hint,explanation)=>({library:'H5P.Blanks 1.14',params:{text:p(prompt+' (máximo dos decimales; coma o punto)'+(unit?' · '+unit:'')),questions:['<p>Resultado: *'+alternatives.join('/')+'*</p>'],overallFeedback:feedback((hint?'Pista: '+hint+'\n':'')+explanation),behaviour:{enableRetry:true,allowRetryIfCorrect:true,enableSolutionsButton:true,enableCheckButton:true,caseSensitive:true,acceptSpellingErrors:false},showSolutions:'Mostrar solución',tryAgain:'Reintentar',checkAnswer:'Comprobar'},metadata:{contentType:'Fill in the Blanks',license:'U',title:'Resultado numérico exacto'}});
 let count=0;const converted=[];
 for(const q of doc.questions){
  if(q.kind==='choice'&&choice){questions.push(makeChoice(q.prompt,q.options,q.correct,q.hint,q.feedback));count++;converted.push({id:q.id,parts:1});continue;}
  if(q.kind==='number'&&blanks){const a=h5pNumericAlternatives(q.answer,q.tolerance);if(a){questions.push(makeNumber(q.prompt,a,q.unit,q.hint,q.feedback));count++;converted.push({id:q.id,parts:1});continue;}}
  if(q.kind==='simulation'&&q.fields.every(f=>f.kind==='choice'?choice:blanks&&h5pNumericAlternatives(f.answer,f.tolerance))){
   for(const f of q.fields){const prompt=q.prompt+'\n'+f.label;questions.push(f.kind==='choice'?makeChoice(prompt,f.options,f.correct,q.hint,q.feedback):makeNumber(prompt,h5pNumericAlternatives(f.answer,f.tolerance),f.unit,q.hint,q.feedback));}
   count++;converted.push({id:q.id,parts:q.fields.length});continue;
  }
  excluded.push({id:q.id,kind:q.kind,reason:'Dependencia ausente, tolerancia numérica no nula o modalidad no trasladable sin alterar la corrección. Conserva la actividad en FP360.'});
 }
 if(!count)throw Error('No hay actividades compatibles con esta referencia.');
 if(questions.length>200)throw Error('Más de 200 preguntas H5P tras descomponer simulaciones; divide el maestro o usa HTML.');
 const issues=['Solo aprendizaje. El estado, los reintentos y la puntuación dependen de H5P.','Las respuestas numéricas son coincidencias textuales de variantes con coma o punto, sin tolerancia; no reproducen toda la validación numérica FP360.','Los simuladores compatibles se descomponen en campos independientes: no son simuladores completos ni evaluación conjunta.','El paquete contiene contenido, no bibliotecas ejecutables; requiere las dependencias instaladas.'];
 if(!acknowledge)throw Error('Confirma las limitaciones H5P y las '+excluded.length+' actividades excluidas.');
 const manifest={...profile,title:doc.title.slice(0,200)+' · Cuestionario formativo',language:'es',license:'U'};
 const content={introPage:{showIntroPage:true,title:esc(doc.title),introduction:p(doc.intro),startButtonText:'Comenzar'},progressType:'textual',passPercentage:0,questions:questions.map(q=>({...q,subContentId:crypto.randomUUID()})),texts:{prevButton:'Anterior',nextButton:'Siguiente',finishButton:'Finalizar',textualProgress:'Pregunta @current de @total'},disableBackwardsNavigation:false,randomQuestions:false,endGame:{showResultPage:true,showSolutionButton:true,showRetryButton:true,message:'Resultados',solutionButtonText:'Mostrar soluciones',retryButtonText:'Reintentar',showAnimations:false},override:{checkButton:true,showSolutionButton:'on',retryButton:'on'}};
 const zip=new JSZip();zip.file('h5p.json',JSON.stringify(manifest,null,2));zip.file('content/content.json',JSON.stringify(content,null,2));
 return {bytes:await zip.generateAsync({type:'arraybuffer',compression:'DEFLATE'}),count,converted,questionCount:questions.length,excluded,issues};
}
