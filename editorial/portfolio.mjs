import {validatePractice,rules as practiceRules,floatingCalculator} from './practice.mjs';
export const SCHEMA='fp360.portfolio.v1';
const fail=(s)=>{throw Error(s)};
function obj(x,keys){if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).length!==keys.length||keys.some(k=>!Object.hasOwn(x,k)))fail('Campos incorrectos: '+keys.join(', '))}
function str(x,max,empty=false){if(typeof x!=='string'||(!empty&&!x.trim())||x.length>max||/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(x))fail('Texto no válido');return x}
function id(x){if(typeof x!=='string'||!/^[A-Za-z0-9_.-]{1,60}$/.test(x))fail('Identificador no válido');return x}
function arr(x,min,max){if(!Array.isArray(x)||x.length<min||x.length>max)fail('Cantidad de elementos fuera de límites');return x}
const finite=(x,min,max)=>typeof x==='number'&&Number.isFinite(x)&&x>=min&&x<=max;
export function validatePortfolio(d){
 obj(d,['schema','module','unit','title','instructions','minimumPerCE','outcomes','activities']);
 if(d.schema!==SCHEMA)fail('Versión no admitida');
 for(const k of ['module','unit','title'])str(d[k],250);str(d.instructions,6000);
 if(!Number.isInteger(d.minimumPerCE)||d.minimumPerCE<1||d.minimumPerCE>20)fail('Mínimo por CE: 1–20');
 const ra=new Set(),ce=new Map(),ids=new Set();
 for(const r of arr(d.outcomes,1,30)){
  obj(r,['id','text','criteria']);id(r.id);str(r.text,3000);if(ra.has(r.id))fail('RA duplicado');ra.add(r.id);
  for(const c of arr(r.criteria,1,30)){obj(c,['id','text']);id(c.id);str(c.text,3000);if(ce.has(c.id))fail('CE duplicado');ce.set(c.id,0)}
 }
 for(const a of arr(d.activities,1,200)){
  const fields=['id','ce','kind','difficulty','prompt','points'];
  if(a.kind==='choice')fields.push('options','correct');
  else if(a.kind==='number')fields.push('answer','tolerance','unit');
  else if(a.kind==='open')fields.push('rubric','solution');
  else fail('Tipo de actividad desconocido');
  obj(a,fields);id(a.id);if(ids.has(a.id))fail('Actividad duplicada');ids.add(a.id);
  if(!ce.has(a.ce))fail('CE no declarado: '+a.ce);ce.set(a.ce,ce.get(a.ce)+1);
  if(!['basic','intermediate','advanced'].includes(a.difficulty))fail('Dificultad inválida');
  str(a.prompt,8000);if(!Number.isInteger(a.points)||!finite(a.points,1,100))fail('Puntos inválidos');
  if(a.kind==='choice'){
   arr(a.options,2,6).forEach(v=>str(v,1200));if(new Set(a.options.map(v=>v.trim().toLowerCase())).size!==a.options.length||!Number.isInteger(a.correct)||a.correct<0||a.correct>=a.options.length)fail('Opciones o respuesta incorrectas');
  }else if(a.kind==='number'){
   if(!finite(a.answer,-1e12,1e12)||!finite(a.tolerance,0,1e12))fail('Respuesta o tolerancia inválida');str(a.unit,80,true);
  }else{
   str(a.solution,6000);let last=-1;
   for(const level of arr(a.rubric,2,10)){obj(level,['points','description']);if(!Number.isInteger(level.points)||!finite(level.points,0,a.points)||level.points<=last)fail('Niveles de rúbrica no crecientes');str(level.description,2000);last=level.points}
   if(a.rubric[0].points!==0||last!==a.points)fail('Rúbrica debe incluir cero y máximo');
  }
 }
 if(new TextEncoder().encode(JSON.stringify(d)).length>512*1024)fail('Máximo 512 KiB');
 return d;
}
export function parsePortfolio(raw){
 if(typeof raw!=='string'||raw.length>1048576||new TextEncoder().encode(raw).length>1048576)fail('Entrada demasiado grande');
 const s=raw.trim(),f=s.match(/^\x60\x60\x60(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n\x60\x60\x60$/i);
 return validatePortfolio(JSON.parse(f?f[1]:s));
}
export function coverage(d){
 validatePortfolio(d);
 return d.outcomes.flatMap(r=>r.criteria.map(c=>{
  const a=d.activities.filter(x=>x.ce===c.id);
  return {ra:r.id,ce:c.id,text:c.text,count:a.length,required:d.minimumPerCE,covered:a.length>=d.minimumPerCE,points:a.reduce((s,x)=>s+x.points,0),open:a.filter(x=>x.kind==='open').length};
 }));
}
export function studentDocument(d,version,learning=null){
 validatePortfolio(d);id(version);
 if(coverage(d).some(c=>!c.covered))fail('Cobertura insuficiente: completa todos los CE antes de exportar');
 if(learning){validatePractice(learning);if(learning.module!==d.module||learning.unit!==d.unit)fail('Aprendizaje y evaluación de unidades distintas');const ce=new Map(coverage(d).map(c=>[c.ce,c.text]));if(learning.criteria.some(c=>ce.get(c.id)!==c.text)||[...ce.keys()].some(k=>!learning.questions.some(q=>q.criteria.includes(k))))fail('Aprendizaje sin cobertura de CE');const norm=x=>x.normalize('NFKC').toLowerCase().trim().replace(/\s+/g,' ');const prompts=new Set(d.activities.map(a=>norm(a.prompt)));if(learning.questions.some(q=>prompts.has(norm(q.prompt))))fail('Actividad evaluable repetida literalmente en aprendizaje');}
 return {schema:'fp360.portfolio.student.v1',version,module:d.module,unit:d.unit,title:d.title,instructions:d.instructions,
  ...(learning?{learning:structuredClone(learning)}:{}),lockAnswers:true,
  activities:d.activities.map(a=>{
   const out={id:a.id,ce:a.ce,kind:a.kind,difficulty:a.difficulty,prompt:a.prompt,points:a.points};
   if(a.kind==='choice')out.options=[...a.options];
   if(a.kind==='number')out.unit=a.unit;
   return out;
  })};
}
// Shared evidence rules, serialized into student HTML. No answer key.
export function evidenceRules(){
 function number(v){if(typeof v!=='string'||v.length>40||!/^[-+]?(?:\d+(?:[.,]\d{1,2})?|[.,]\d{1,2})$/.test(v.trim()))return null;const n=Number(v.trim().replace(',','.'));return Number.isFinite(n)&&Math.abs(n)<=1e12?n:null}
 function valid(a,v){
  if(v===null)return true;
  const index=(x,n)=>Number.isInteger(x)&&x>=0&&x<n;
  if(a.kind==='choice')return index(v,a.options.length);
  if(a.kind==='number')return number(v)!==null;
  if(a.kind==='multi')return Array.isArray(v)&&v.length>=1&&v.length<=a.options.length&&new Set(v).size===v.length&&v.every(x=>index(x,a.options.length));
  if(a.kind==='order'||a.kind==='matching'){const n=a.kind==='order'?a.options.length:a.right.length;return Array.isArray(v)&&v.length===n&&v.some(x=>x!==null)&&v.every(x=>x===null||index(x,n));}
  return typeof v==='string'&&v.length<=(a.kind==='short'?250:4000)&&v.trim().length>0;
 }
 function check(e,d){
  if(!e||Object.keys(e).some(k=>!['schema','version','student','finished','answers','updated','invalidated'].includes(k))||Object.keys(e).length!==(Object.hasOwn(e,'invalidated')?7:6)||e.schema!=='fp360.portfolio.evidence.v1'||e.version!==d.version||typeof e.student!=='string'||!/^[A-Za-z0-9_-]{1,40}$/.test(e.student)||typeof e.finished!=='boolean'||!Array.isArray(e.answers)||e.answers.length!==d.activities.length||typeof e.updated!=='string'||e.updated.length>35||!Number.isFinite(Date.parse(e.updated)))throw Error('Evidencia incompatible');
  const invalid=e.invalidated??[];if(!Array.isArray(invalid)||invalid.length>d.activities.length||new Set(invalid.map(x=>x?.id)).size!==invalid.length||invalid.some(x=>!x||Object.keys(x).length!==3||!d.activities.some(a=>a.id===x.id)||!['salida de pantalla completa','cambio de pestaña o ventana oculta'].includes(x.reason)||typeof x.at!=='string'||x.at.length>35||!Number.isFinite(Date.parse(x.at))))throw Error('Registro de invalidaciones incompatible');
  for(let i=0;i<e.answers.length;i++){const a=e.answers[i];if(!a||Object.keys(a).length!==2||a.id!==d.activities[i].id||!valid(d.activities[i],a.value)||(e.finished&&!d.allowBlank&&a.value===null&&!invalid.some(x=>x.id===a.id)))throw Error('Respuesta inválida o incompleta: '+d.activities[i].id)}
  return e;
 }
 return {number,valid,check};
}
export function assess(d,version,evidence,manual={}){
 const pub=studentDocument(d,version),R=evidenceRules();R.check(evidence,pub);
 if(!evidence.finished)fail('Evidencia no finalizada: no se califica como entrega');
 if(!manual||typeof manual!=='object'||Array.isArray(manual))fail('Rúbricas no válidas');
 for(const k of Object.keys(manual))if(!d.activities.some(a=>a.id===k&&a.kind==='open'))fail('Valoración de actividad desconocida: '+k);
 const items=d.activities.map((a,i)=>{
  const v=evidence.answers[i].value;let points=null,comment='';
  const incident=evidence.invalidated?.find(x=>x.id===a.id);
  if(incident){points=0;comment='Actividad invalidada por incidencia de supervisión: '+incident.reason;}
  else if(a.kind==='choice')points=v===a.correct?a.points:0;
  else if(a.kind==='number')points=Math.abs(R.number(v)-a.answer)<=a.tolerance+Number.EPSILON*Math.max(1,Math.abs(a.answer))*4?a.points:0;
  else if(Object.hasOwn(manual,a.id)){
   const mark=manual[a.id];obj(mark,['points','comment']);str(mark.comment,2000);
   if(!a.rubric.some(l=>l.points===mark.points))fail('Nivel no incluido en rúbrica: '+a.id);
   points=mark.points;comment=mark.comment;
  }
  return {id:a.id,ce:a.ce,kind:a.kind,points,max:a.points,comment,pending:points===null,...(incident?{invalidation:incident}:{})};
 });
 function aggregate(rows){
  const max=rows.reduce((s,r)=>s+r.max,0),earned=rows.reduce((s,r)=>s+(r.points??0),0),pending=rows.filter(r=>r.pending).length;
  return {max,earned,pending,percent:pending||!max?null:Math.round(10000*earned/max)/100};
 }
 const criteria=coverage(d).map(c=>({...c,...aggregate(items.filter(i=>i.ce===c.ce))}));
 const outcomes=d.outcomes.map(r=>({ra:r.id,...aggregate(items.filter(i=>r.criteria.some(c=>c.id===i.ce)))}));
 return {schema:'fp360.portfolio.report.v1',version,student:evidence.student,module:d.module,unit:d.unit,items,criteria,outcomes,summary:aggregate(items),feedback:items.map((i,n)=>({id:i.id,ce:i.ce,points:i.points,max:i.max,text:i.invalidation?i.comment:i.kind==='choice'?(i.points?'Correcto. ':'Respuesta incorrecta. ')+'Respuesta de referencia: '+d.activities[n].options[d.activities[n].correct]:i.kind==='number'?(i.points?'Correcto. ':'Revisa el cálculo. ')+'Resultado de referencia: '+d.activities[n].answer+' '+d.activities[n].unit:i.comment||'Pendiente de valoración docente.'})),status:'REVISIÓN DOCENTE PENDIENTE',warning:'La evidencia local no autentica identidad ni autoría. Puntuación por suma de puntos, no calificación oficial ni aplicación de ponderaciones de programación.'};
}
const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
function runtime(d,R,P,calculatorFactory,guardFactory){
 const $=id=>document.getElementById(id),el=(tag,s)=>{const e=document.createElement(tag);if(s!==undefined)e.textContent=s;return e};
 let e=null,verified='',locked=false,closed=false,learningDone=!d.learning,training=null;
 const trainingKey=()=>key()+'.learning';
 const locksKey=()=>key()+'.confirmed';
 let confirmed=Object.create(null),currentQuestion=0,pendingConfirmation=null;
 function cancelConfirmation(){if(pendingConfirmation)pendingConfirmation(false);}
 function ask(message){
  if(!d.session?.supervised)return Promise.resolve(confirm(message));
  if(blocked()||pendingConfirmation)return Promise.resolve(false);
  return new Promise(resolve=>{const panel=el('section');panel.setAttribute('role','dialog');panel.setAttribute('aria-label','Confirmación de actividad');panel.setAttribute('aria-modal','true');panel.style.cssText='position:fixed;inset:0;z-index:9000;background:#edf2f5;color:#193548;padding:32px;overflow:auto;';const heading=el('h2','Confirmar operación'),accept=el('button','Confirmar'),cancel=el('button','Cancelar');panel.append(heading,el('p',message),accept,cancel);const main=document.querySelector('main');main.inert=true;calculator?.setLocked(true);pendingConfirmation=value=>{pendingConfirmation=null;panel.remove();main.inert=blocked();calculator?.setLocked(blocked());resolve(value);};accept.onclick=()=>pendingConfirmation?.(true);cancel.onclick=()=>pendingConfirmation?.(false);document.body.append(panel);cancel.focus();});
 }
 const penaltyMode=d.session?.supervised===true&&d.session?.zeroOnViolation===true;
 const invalidFor=id=>e?.invalidated?.find(x=>x.id===id);
 const invalidateCurrent=reason=>{if(!penaltyMode||!e||e.finished||!learningDone||!['salida de pantalla completa','cambio de pestaña o ventana oculta'].includes(reason))return;const id=d.activities[currentQuestion]?.id;if(!id||invalidFor(id))return;const incident={id,reason,at:new Date().toISOString()};e.invalidated=[...(e.invalidated||[]),incident];e.updated=incident.at;try{localStorage.setItem(key()+'.invalidated',JSON.stringify(e.invalidated));}catch(err){msg('No se pudo conservar el registro local de invalidación. Consulta al docente.');}};
 const calculator=calculatorFactory(d.session?.calculator===true),guard=guardFactory(d.session,()=>e&&!closed&&learningDone,()=>e?key():'',reason=>{cancelConfirmation();invalidateCurrent(reason);verified='';persist();},()=>{render();refresh();},calculator,()=>e?{version:d.version,student:e.student,finished:e.finished}:null);
 const blocked=()=>guard.blocked();
 function saveLocks(){try{localStorage.setItem(locksKey(),JSON.stringify(confirmed));return true}catch(err){msg('No se pudo conservar el bloqueo local. Trabaja bajo supervisión docente.');return false}}
 function restoreLocks(){try{const raw=localStorage.getItem(locksKey());if(raw){const old=JSON.parse(raw);for(const [id,v] of Object.entries(old)){const i=d.activities.findIndex(a=>a.id===id);if(i<0||v===null||!R.valid(d.activities[i],v))throw Error('Bloqueo inválido');confirmed[id]=v;e.answers[i].value=v;}}}catch(err){locked=true;msg('Registro de confirmación dañado; consulta al docente.');}}
 function persistTraining(){try{localStorage.setItem(trainingKey(),JSON.stringify(training));return true}catch(err){msg('No se pudo guardar el aprendizaje local.');return false}}
 function renderTraining(){
  const root=$('learning');root.replaceChildren();if(!d.learning||!e)return;
  if(!training){training={answers:d.learning.questions.map(()=>null),solved:d.learning.questions.map(()=>false),done:false};try{const raw=localStorage.getItem(trainingKey());if(raw){const t=JSON.parse(raw);if(Array.isArray(t.answers)&&t.answers.length===training.answers.length&&t.answers.every((v,i)=>P.valid(d.learning.questions[i],v))&&Array.isArray(t.solved)&&t.solved.length===t.answers.length&&t.solved.every(v=>typeof v==='boolean')&&typeof t.done==='boolean')training=t;}}catch(err){msg('No se pudo recuperar el progreso formativo.');}learningDone=training.done;}
  root.append(el('h2','Fase 1 · Aprende y practica'),el('p','Sin calificación. Puedes consultar pistas y repetir tantas veces como necesites.'));
  if(learningDone){root.append(el('p',d.session?.supervised&&!closed?'Fase formativa realizada. Las pistas y ejercicios de aprendizaje quedan ocultos durante la evaluación.':'Fase formativa realizada. Puedes volver a practicar sin modificar tus respuestas evaluables.'));if(d.session?.supervised&&!closed)return;}
  d.learning.questions.forEach((q,i)=>{const card=el('section');card.className='card';card.append(el('h3','Práctica '+(i+1)),el('p',q.prompt));const update=v=>{training.answers[i]=P.valid(q,v)?v:null;persistTraining();};
   if(q.kind==='choice'){q.options.forEach((o,j)=>{const l=el('label'),x=el('input');x.type='radio';x.name='learn'+i;x.checked=training.answers[i]===j;x.onchange=()=>update(j);l.append(x,document.createTextNode(' '+o));card.append(l);});}
   else if(q.kind==='simulation'){const values=Array.isArray(training.answers[i])?[...training.answers[i]]:q.fields.map(()=>null);q.fields.forEach((f,j)=>{const l=el('label',f.label+(f.unit?' '+f.unit:'')),x=el(f.kind==='choice'?'select':'input');if(f.kind==='choice'){const empty=el('option','Selecciona…');empty.value='';x.append(empty);f.options.forEach((o,k)=>{const opt=el('option',o);opt.value=String(k);x.append(opt);});x.value=values[j]??'';x.onchange=()=>{values[j]=x.value===''?null:Number(x.value);update([...values]);};}else{x.inputMode='decimal';x.title='Máximo dos decimales; coma o punto';x.addEventListener('input',()=>{x.value=x.value.replace(/\./g,',');});x.value=values[j]??'';x.oninput=()=>{values[j]=P.number(x.value)===null?null:x.value;update([...values]);};}l.append(x);card.append(l);});}
   else{const l=el('label','Respuesta '+q.unit),x=el('input');x.inputMode='decimal';x.title='Máximo dos decimales; coma o punto';x.addEventListener('input',()=>{x.value=x.value.replace(/\./g,',');});x.value=training.answers[i]??'';x.oninput=()=>update(x.value);l.append(x);card.append(l);}
   const hint=el('details');hint.append(el('summary','Ver pista'),el('p',q.hint||'Revisa el ejemplo del manual.'));card.append(hint);
   const feedback=el('p');feedback.setAttribute('role','status');const check=el('button','Comprobar y volver a intentar');check.onclick=()=>{const result=P.score([q],[training.answers[i]]).items[0];if(result.ok)training.solved[i]=true;persistTraining();feedback.textContent=result.done?(result.ok?'Correcto. ':'Todavía puedes mejorar. ')+q.feedback:'Completa los campos antes de comprobar.';};card.append(check,feedback);root.append(card);});
  const next=el('button','Pasar a las actividades evaluables');next.disabled=learningDone;next.onclick=()=>{if(!training.solved.every(Boolean)){msg('Practica y comprueba correctamente todas las actividades antes de avanzar.');return;}training.done=true;learningDone=true;persistTraining();guard.activate();render();msg('Fase de aprendizaje completada. Comienza la evaluación.');};root.append(next);root.querySelectorAll('input,select,button').forEach(x=>{if(locked||closed||e.finished)x.disabled=true;});
 }
 const key=()=> 'fp360.portfolio.'+d.version+'.'+e.student;
 const serial=()=>JSON.stringify(e);
 const fresh=student=>({schema:'fp360.portfolio.evidence.v1',version:d.version,student,finished:false,answers:d.activities.map(a=>({id:a.id,value:null})),updated:new Date().toISOString()});
 function msg(s){$('status').textContent=s}
 function persist(){try{localStorage.setItem(key(),serial());return true}catch(err){msg('Almacenamiento no disponible. Conserva una copia JSON.');return false}}
 function refresh(){
  const invalid=!!$('activities').querySelector('[aria-invalid="true"]');
  const complete=e&&!blocked()&&!invalid&&(d.allowBlank||e.answers.every(a=>a.value!==null||invalidFor(a.id)))&&(!d.lockAnswers||d.activities.every(a=>Object.hasOwn(confirmed,a.id)||invalidFor(a.id))),ok=e&&verified===serial();
  $('download').disabled=!e||locked||closed||blocked()||invalid;$('verify').disabled=!e||locked||closed||blocked()||invalid;
  $('finish').disabled=!e||locked||closed||e.finished||!complete||!ok||blocked();
  $('exit').disabled=!e||locked||closed||!ok||blocked()||(d.session?.supervised&&!e.finished);
  $('restore').disabled=!e||closed||e.finished||blocked();
  $('progress').textContent=e?e.answers.filter(a=>a.value!==null).length+' / '+d.activities.length+' respuestas · '+(e.finished?'Entrega final':'En elaboración')+(ok?' · Copia verificada':' · Copia pendiente'):'Identifica tu código de entrega.';
  $('learning').querySelectorAll('input,select,button').forEach(x=>{if(locked||closed||e.finished)x.disabled=true;});
  $('activities').querySelectorAll('input,textarea,select,button').forEach(x=>x.disabled=locked||closed||e.finished||!learningDone||blocked()||Object.hasOwn(confirmed,x.closest('[data-activity]')?.dataset.activity)||!!invalidFor(x.closest('[data-activity]')?.dataset.activity));
  const nav=$('activities').querySelectorAll('nav button');if(nav.length===2){nav[0].disabled=locked||closed||blocked()||currentQuestion===0;nav[1].disabled=locked||closed||blocked()||currentQuestion===d.activities.length-1;}
 }
 function change(i,v){if(locked||closed||e.finished||!learningDone||blocked()||(Object.hasOwn(confirmed,d.activities[i].id)||invalidFor(d.activities[i].id)))return;e.answers[i].value=R.valid(d.activities[i],v)?v:null;e.updated=new Date().toISOString();verified='';if(persist())msg('Progreso guardado en este navegador.');refresh()}
 function render(){
  const root=$('activities');root.replaceChildren();
  if(!e){refresh();return}
  renderTraining();if(!learningDone){refresh();return;}
  if(d.lockAnswers)root.append(el('h2','Fase 2 · Demuestra lo aprendido'),el('p','Cada respuesta se confirma una sola vez. Después no se puede modificar. Recibirás la valoración y la explicación de tus resultados tras la corrección docente.'));
  if(penaltyMode){const nav=el('nav');nav.setAttribute('aria-label','Navegación de preguntas');const previous=el('button','Anterior'),next=el('button','Siguiente');previous.disabled=currentQuestion===0;next.disabled=currentQuestion===d.activities.length-1;previous.onclick=()=>navigate(-1);next.onclick=()=>navigate(1);const position=el('p','Actividad '+(currentQuestion+1)+' de '+d.activities.length+' · Incidencia en la actividad visible: 0 puntos.');nav.append(position,previous,next);root.append(nav);}
  d.activities.forEach((a,i)=>{
   if(penaltyMode&&i!==currentQuestion)return;
   const card=el('section');card.className='card';card.dataset.activity=a.id;card.append(el('h2','Actividad '+(i+1)+' · '+a.id),el('p',a.ce+' · '+a.difficulty+' · '+a.points+' puntos'),el('p',a.prompt));
   if(a.kind==='choice'){const fs=el('fieldset');fs.append(el('legend','Selecciona una respuesta'));a.options.forEach((v,j)=>{const label=el('label'),x=el('input');x.type='radio';x.name='a'+i;x.checked=e.answers[i].value===j;x.onchange=()=>change(i,j);label.append(x,document.createTextNode(' '+v));fs.append(label)});if(d.allowBlank){const clear=el('button','Dejar en blanco');clear.type='button';clear.onclick=()=>{if(locked||closed||e.finished)return;change(i,null);render()};fs.append(clear)}card.append(fs)}
   else if(a.kind==='multi'){
    const fs=el('fieldset');fs.append(el('legend','Selecciona todas las opciones correctas'));const selected=new Set(e.answers[i].value||[]);
    a.options.forEach((v,j)=>{const label=el('label'),x=el('input');x.type='checkbox';x.checked=selected.has(j);x.onchange=()=>{if(x.checked)selected.add(j);else selected.delete(j);change(i,selected.size?[...selected].sort((a,b)=>a-b):null);};label.append(x,document.createTextNode(' '+v));fs.append(label)});card.append(fs);
   }else if(a.kind==='order'||a.kind==='matching'){
    const matching=a.kind==='matching',options=matching?a.right:a.options,labels=matching?a.left:options.map((_,j)=>'Posición '+(j+1)),values=Array.isArray(e.answers[i].value)?[...e.answers[i].value]:labels.map(()=>null);
    const fs=el('fieldset');fs.append(el('legend',matching?'Relaciona cada elemento con su correspondencia':'Ordena los elementos seleccionando uno en cada posición'));
    labels.forEach((v,j)=>{const label=el('label',v),x=el('select'),empty=el('option','Sin responder');empty.value='';x.append(empty);options.forEach((o,k)=>{const op=el('option',o);op.value=String(k);x.append(op)});x.value=values[j]??'';x.onchange=()=>{values[j]=x.value===''?null:Number(x.value);change(i,values.some(x=>x!==null)?[...values]:null)};label.append(x);fs.append(label)});card.append(fs);
   }else{const label=el('label',a.kind==='number'?'Respuesta numérica '+a.unit+' (máximo dos decimales; coma o punto; sin separador de miles)':a.kind==='short'?'Respuesta breve exacta':'Respuesta razonada'),x=el(a.kind==='open'?'textarea':'input');if(a.kind==='number'){x.inputMode='decimal';x.title='Máximo dos decimales; coma o punto';x.addEventListener('input',()=>{x.value=x.value.replace(/\./g,',');});x.maxLength=40}else if(a.kind==='short')x.maxLength=250;else{x.rows=6;x.maxLength=4000}x.value=e.answers[i].value??'';x.oninput=()=>{const v=x.value;change(i,R.valid(a,v)?v:null);x.setAttribute('aria-invalid',String(v!==''&&!R.valid(a,v)));refresh()};label.append(x);card.append(label)}
   if(d.allowBlank&&a.kind!=='choice'){const clear=el('button','Dejar en blanco');clear.type='button';clear.onclick=()=>{if(locked||closed||e.finished)return;change(i,null);render()};card.append(clear);}
   if(d.lockAnswers){const done=Object.hasOwn(confirmed,a.id),button=el('button',done?'Respuesta confirmada':'Confirmar respuesta definitiva');button.onclick=async()=>{if(locked||closed||e.finished||blocked()||Object.hasOwn(confirmed,a.id)||e.answers[i].value===null||invalidFor(a.id)||card.querySelector('[aria-invalid="true"]')){msg('Introduce una respuesta válida.');return;}if(!await ask('¿Confirmar esta respuesta? No podrás modificarla.')||blocked()||invalidFor(a.id)||closed||e.finished)return;confirmed[a.id]=e.answers[i].value;if(!saveLocks()){delete confirmed[a.id];return;}verified='';persist();render();msg('Respuesta registrada. La retroalimentación detallada se entregará tras la corrección.');};card.append(button);}
   if(invalidFor(a.id)){const note=el('p','Actividad invalidada: 0 puntos. Respuesta conservada. Motivo: '+invalidFor(a.id).reason);note.setAttribute('role','status');card.append(note);}
   root.append(card);
  });refresh();
 }
 function navigate(delta){if(locked||closed||blocked())return;if($('activities').querySelector('[aria-invalid="true"]')){msg('Corrige el formato numérico antes de cambiar de actividad.');return;}currentQuestion=Math.max(0,Math.min(d.activities.length-1,currentQuestion+delta));try{localStorage.setItem(key()+'.question',String(currentQuestion));}catch{}render();
 }
 $('start').onclick=()=>{
  if(e)return;const student=$('student').value.trim();if(d.assignedStudent&&student!==d.assignedStudent){msg('Código distinto al asignado.');return}if(!/^[A-Za-z0-9_-]{1,40}$/.test(student)){msg('Introduce el código asignado, sin nombres ni DNI.');return}
  e=fresh(student);$('student').disabled=true;$('start').disabled=true;
  let raw=null;try{raw=localStorage.getItem(key())}catch(err){msg('Almacenamiento no disponible: trabaja con copias.')}
  if(raw){try{const old=R.check(JSON.parse(raw),d);if(old.student!==student)throw Error('Código distinto');e=old;msg('Progreso recuperado.')}catch(err){locked=true;msg('Estado local dañado. Recupera una copia válida; no se sobrescribirá automáticamente.')}}
  if(penaltyMode){try{const saved=Number(localStorage.getItem(key()+'.question'));if(Number.isInteger(saved)&&saved>=0&&saved<d.activities.length)currentQuestion=saved;const raw=localStorage.getItem(key()+'.invalidated');if(raw){const old=JSON.parse(raw);const merged=[...new Map([...(e.invalidated||[]),...old].map(x=>[x.id,x])).values()];const candidate={...e,invalidated:merged};R.check(candidate,d);e=candidate;persist();}}catch(err){locked=true;msg('Registro de invalidaciones dañado; consulta al docente.');}}
  if(d.lockAnswers){restoreLocks();if(e.finished)for(const a of e.answers)if(a.value!==null)confirmed[a.id]=a.value;}render();if(learningDone)guard.activate();
 };
 $('download').onclick=()=>{if(!e||locked||closed||blocked()||$('activities').querySelector('[aria-invalid="true"]'))return;const url=URL.createObjectURL(new Blob([serial()],{type:'application/json'})),a=el('a');a.href=url;a.download='FP360_'+d.version+'_'+e.student+(e.finished?'_entrega':'_copia')+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);msg('Selecciona el archivo descargado para verificarlo.')};
 $('verify').onclick=()=>{if(!blocked()){guard.fileDialog();$('verifyFile').click();}};
 $('verifyFile').onchange=async()=>{guard.fileDialogEnded();const f=$('verifyFile').files[0];$('verifyFile').value='';if(!f||!e||locked||closed||blocked())return;try{if(f.size>4000000)throw Error('Archivo demasiado grande');const raw=await f.text();R.check(JSON.parse(raw),d);if(blocked()||raw!==serial())throw Error('No coincide exactamente con el estado actual o la sesión está bloqueada');verified=serial();msg('Copia verificada.')}catch(err){verified='';msg(err.message)}refresh()};
 $('restore').onclick=()=>{if(!blocked()){guard.fileDialog();$('restoreFile').click();}};
 $('restoreFile').onchange=async()=>{guard.fileDialogEnded();const f=$('restoreFile').files[0];$('restoreFile').value='';if(!f||!e||e.finished||closed||blocked())return;try{if(f.size>4000000)throw Error('Archivo demasiado grande');const incoming=R.check(JSON.parse(await f.text()),d);if(incoming.student!==e.student||e.finished||closed||blocked())throw Error('Código o estado incompatible');if(!await ask('¿Recuperar copia y sustituir el progreso local?')||blocked()||closed||e.finished)return;if(d.lockAnswers&&Object.entries(confirmed).some(([id,v])=>JSON.stringify(incoming.answers.find(a=>a.id===id)?.value)!==JSON.stringify(v)))throw Error('La copia modifica una respuesta ya confirmada.');if((e.invalidated||[]).some(x=>!incoming.invalidated?.some(y=>y.id===x.id&&y.reason===x.reason&&y.at===x.at)||JSON.stringify(incoming.answers.find(a=>a.id===x.id)?.value)!==JSON.stringify(e.answers.find(a=>a.id===x.id)?.value)))throw Error('La copia elimina una invalidación registrada o modifica su respuesta.');e=incoming;locked=false;verified='';persist();render()}catch(err){msg(err.message)}};
 $('finish').onclick=async()=>{if(!e||locked||closed||blocked()||e.finished||$('activities').querySelector('[aria-invalid="true"]')||verified!==serial()||(!d.allowBlank&&e.answers.some(a=>a.value===null&&!invalidFor(a.id)))||(d.lockAnswers&&!d.activities.every(a=>Object.hasOwn(confirmed,a.id)||invalidFor(a.id))))return;if(!await ask('¿Cerrar la edición? Tendrás que descargar y verificar la entrega final.')||blocked()||closed||e.finished||verified!==serial())return;e.finished=true;e.updated=new Date().toISOString();verified='';persist();render();msg('Descarga y verifica la entrega final antes de salir.')};
 $('exit').onclick=()=>{if(!e||locked||closed||blocked()||verified!==serial()||(d.session?.supervised&&!e.finished))return;persist();closed=true;guard.end();refresh();msg('Salida controlada. Puedes cerrar la pestaña. Entrega al docente el JSON finalizado.')};
 window.addEventListener('beforeunload',event=>{if(e&&!closed&&(d.session?.supervised||verified!==serial())){event.preventDefault();event.returnValue=''}});
 if(d.assignedStudent){$('student').value=d.assignedStudent;$('student').readOnly=true;}refresh();
}
export function buildPortfolioHtml(d,version,images={},draft=true,learning=null,session=null){
 return buildStudentHtml(studentDocument(d,version,learning),images,draft,session);
}
export function buildStudentHtml(pub,images={},draft=true,session=null){
 const config=normalizeSessionPolicy(session);if(config)pub={...pub,session:config};
 const a=images.roles||{};
 if(!draft&&(!a.header||!a.footer))fail('Faltan cabecera y pie');
 const img=(x,alt)=>{if(!x)return '';if(!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(x.data))fail('Imagen inválida');return '<img class="band" src="'+x.data+'" alt="'+alt+'">'};
 const data=JSON.stringify(pub).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
 const script='('+runtime.toString()+')('+data+',('+evidenceRules.toString()+')(),('+practiceRules.toString()+')(),('+floatingCalculator.toString()+'),('+supervisionGuard.toString()+'));';
 return '<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;; script-src &#39;unsafe-inline&#39;; style-src &#39;unsafe-inline&#39;; img-src data: blob:; connect-src &#39;none&#39;; base-uri &#39;none&#39;"><title>'+esc(pub.title)+'</title><style>*{box-sizing:border-box}body{margin:0;background:#edf2f5;color:#193548;font:16px/1.6 system-ui,Arial;overflow-wrap:anywhere}main{max-width:1000px;margin:auto;padding:20px}header,footer{background:#103b62;color:white;padding:20px 24px}.band{width:100%;height:90px;object-fit:cover;display:block}.card{background:white;border:1px solid #cbd9df;border-radius:12px;padding:24px;margin:16px 0}label{display:block;padding:6px}textarea,input:not([type=radio]){display:block;width:100%;font:inherit;padding:10px;border:1px solid #819ba9;border-radius:5px}button{font:inherit;padding:10px 14px;margin:5px;background:#007f83;color:white;border:0;border-radius:5px}button:disabled{opacity:.5}p{white-space:pre-wrap}fieldset{min-width:0}input[aria-invalid=true]{border:2px solid #b52d36}:focus-visible{outline:3px solid #d6a43b}</style></head><body>'+img(a.header,'Cabecera original')+'<header><p>'+(draft?'BORRADOR | ':'REVISIÓN DOCENTE | ')+(pub.allowBlank?'PRUEBA OBJETIVA':'PORTAFOLIO EVALUABLE')+'</p><h1>'+esc(pub.title)+'</h1><p>'+esc(pub.module+' | '+pub.unit)+'</p></header><main><section class="card"><p>'+esc(pub.instructions)+'</p><p>Las soluciones formativas pueden consultarse; no se incluyen las soluciones de evaluación. La evidencia local no certifica autoría ni impide utilizar otras herramientas. Usa exclusivamente tu código asignado, no datos identificativos.</p><label>Código de entrega<input id="student" maxlength="40"></label><button id="start">Abrir actividad</button><p id="progress" aria-live="polite"></p></section><div id="learning"></div><div id="activities"></div><section class="card"><h2>Copias y entrega</h2><p>Descarga y verifica el archivo real antes de finalizar. Después de finalizar, descarga y verifica el nuevo archivo de entrega. No se puede impedir el cierre externo del navegador.</p><button id="download">Descargar JSON</button><button id="verify">Verificar copia</button><button id="finish">Finalizar entrega</button><button id="exit">Cerrar actividad</button><button id="restore">Recuperar copia</button><input hidden type="file" id="verifyFile" accept=".json"><input hidden type="file" id="restoreFile" accept=".json"><p id="status" role="status"></p></section></main>'+img(a.footer,'Pie original')+'<footer>Motor Editorial FP360</footer><script>'+script+'</script></body></html>';
}


const PIN_ITERATIONS=150000;
export function normalizeSessionPolicy(p){
 if(p==null)return null;
 if(!p||typeof p!=='object'||typeof p.calculator!=='boolean'||typeof p.supervised!=='boolean')fail('Política de sesión inválida');
 if(!p.supervised)return {supervised:false,calculator:p.calculator};
 if(typeof p.salt!=='string'||!/^[a-f0-9]{32}$/.test(p.salt)||typeof p.verifier!=='string'||!/^[a-f0-9]{64}$/.test(p.verifier)||p.iterations!==PIN_ITERATIONS)fail('Configura la contraseña docente antes de activar la supervisión.');
 return {supervised:true,calculator:p.calculator,salt:p.salt,verifier:p.verifier,iterations:p.iterations,...(p.zeroOnViolation===true?{zeroOnViolation:true}:{})};
}
export async function makeSessionPolicy(supervised,calculator,password,zeroOnViolation=false){
 if(!supervised)return normalizeSessionPolicy({supervised:false,calculator:!!calculator});
 if(typeof password!=='string'||password.length<8||password.length>128||!password.trim())fail('Contraseña docente de 8 a 128 caracteres.');
 const salt=crypto.getRandomValues(new Uint8Array(16)),hex=x=>Array.from(x,b=>b.toString(16).padStart(2,'0')).join('');
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveBits']);
 const verifier=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt,iterations:PIN_ITERATIONS},key,256);
 return normalizeSessionPolicy({supervised:true,calculator:!!calculator,salt:hex(salt),verifier:hex(new Uint8Array(verifier)),iterations:PIN_ITERATIONS,zeroOnViolation});
}
// A local HTML is not a secure kiosk: this records/blocks normal UI use only.
// No claim of identifying AI, preventing OS shortcuts or authenticating evidence.
export function supervisionGuard(policy,active,storageKey,save,refresh,calculator,identity=()=>null){
 let locked=false,started=false,ended=false,entered=false,busy=false,events=[],reason='',lastAttempt=0,dialogUntil=0;
 const enabled=policy?.supervised===true;
 if(!enabled)return {blocked:()=>false,activate(){},end(){},fileDialog(){},fileDialogEnded(){}};
 const box=document.createElement('section');box.hidden=true;box.setAttribute('role','dialog');box.setAttribute('aria-modal','true');
 box.style.cssText='position:fixed;inset:0;z-index:10000;background:#edf2f5;color:#193548;overflow:auto;padding:32px;display:none;';
 const title=document.createElement('h2'),message=document.createElement('p'),password=document.createElement('input'),button=document.createElement('button'),status=document.createElement('p');
 password.type='password';password.autocomplete='off';password.maxLength=128;password.placeholder='Contraseña del docente';password.setAttribute('aria-label','Contraseña del docente');status.setAttribute('role','status');
 box.append(title,message,password,button,status);document.body.append(box);
 const logKey=()=>storageKey()+'.supervision';
 const persist=()=>{try{localStorage.setItem(logKey(),JSON.stringify({locked,entered,events}));}catch(e){status.textContent='No se pudo conservar el registro local. Consulta al docente.';}};
 const add=kind=>{if(events.length<500)events.push({at:new Date().toISOString(),kind});persist();};
 function show(){
  box.hidden=false;box.style.display='block';title.textContent=locked?'Actividad bloqueada':'Iniciar en pantalla completa';
  message.textContent=locked?'Incidencia: '+reason+'. Solicita al docente el desbloqueo.'+(policy.zeroOnViolation&&!identity()?.finished&&['salida de pantalla completa','cambio de pestaña o ventana oculta'].includes(reason)?' La actividad visible queda invalidada con 0 puntos.':' No se aplica una nueva invalidación por esta incidencia.'):'La evaluación requiere pantalla completa. Salir de ella o cambiar de pestaña bloqueará la sesión. No es un sistema seguro de vigilancia del dispositivo.';
  password.hidden=!locked;button.textContent=locked?'Desbloquear y volver a pantalla completa':'Entrar en pantalla completa';calculator?.setLocked(true);
  for(const node of document.querySelectorAll('header,main,footer,.band'))node.inert=true;
 }
 function hide(){box.hidden=true;box.style.display='none';calculator?.setLocked(false);for(const node of document.querySelectorAll('header,main,footer,.band'))node.inert=false;}
 function lock(why){if(!started||ended||!active()||locked)return;locked=true;reason=Date.now()<dialogUntil?'interrupción durante diálogo de archivo autorizado':why;dialogUntil=0;save(reason);add(reason);show();refresh();}
 async function verify(value){
  const salt=Uint8Array.from(policy.salt.match(/../g),x=>parseInt(x,16));
  const k=await crypto.subtle.importKey('raw',new TextEncoder().encode(value),'PBKDF2',false,['deriveBits']);
  const b=new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt,iterations:policy.iterations},k,256));
  return Array.from(b,x=>x.toString(16).padStart(2,'0')).join('')===policy.verifier;
 }
 button.onclick=async()=>{
  if(busy||ended)return;busy=true;button.disabled=true;status.textContent='';
  try{
   if(locked){
    if(Date.now()-lastAttempt<1500)throw Error('Espera antes de volver a intentarlo.');lastAttempt=Date.now();
    const value=password.value;password.value='';
    // Request fullscreen in the click gesture; remain locked until verification.
    if(!document.fullscreenElement){if(!document.documentElement.requestFullscreen)throw Error('Este navegador no permite pantalla completa.');await document.documentElement.requestFullscreen();}
    if(!await verify(value)){add('desbloqueo rechazado');throw Error('Contraseña incorrecta.');}
    if(!document.fullscreenElement||document.hidden)throw Error('No se pudo recuperar la pantalla completa.');
    locked=false;entered=true;add('desbloqueo docente');
   }else{
    if(!document.documentElement.requestFullscreen)throw Error('Este navegador no permite pantalla completa.');
    if(!document.fullscreenElement)await document.documentElement.requestFullscreen();
    if(!document.fullscreenElement||document.hidden)throw Error('No se pudo activar la pantalla completa.');
    entered=true;add('inicio supervisado');
   }
   hide();refresh();
  }catch(e){status.textContent=String(e.message||e);show();}finally{busy=false;button.disabled=false;}
 };
 document.addEventListener('fullscreenchange',()=>{if(entered&&!document.fullscreenElement)lock('salida de pantalla completa');});
 document.addEventListener('visibilitychange',()=>{if(entered&&document.hidden)lock('cambio de pestaña o ventana oculta');});
 // Clipboard/context menu restrictions apply only to the supervised evaluation,
 // not to training or accessibility accommodations when disabled by teacher.
 for(const type of ['copy','cut','paste','contextmenu'])document.addEventListener(type,event=>{if(started&&!ended&&active()&&entered&&!locked&&!box.contains(event.target)){event.preventDefault();}},true);
 document.addEventListener('keydown',event=>{if(started&&!ended&&active()&&entered&&!locked&&((event.ctrlKey||event.metaKey)&&['c','v','x','p','s','u'].includes(event.key.toLowerCase()))){event.preventDefault();}},true);
 const exportLog=document.createElement('button');exportLog.type='button';exportLog.textContent='Descargar registro de incidencias';exportLog.onclick=()=>{if(!identity())return;const a=document.createElement('a'),url=URL.createObjectURL(new Blob([JSON.stringify({schema:'fp360.supervision.v1',...identity(),events,warning:'Registro local orientativo, no prueba de uso de IA ni de autoría.'},null,2)],{type:'application/json'}));a.href=url;a.download='FP360_incidencias_'+(identity()?.version||'sesion')+'_'+(identity()?.student||'sin_codigo')+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);};document.querySelector('main').append(exportLog);
 for(const id of ['verifyFile','restoreFile'])document.getElementById(id)?.addEventListener('cancel',()=>{dialogUntil=0;});
 return {fileDialog(){dialogUntil=Date.now()+1500;},fileDialogEnded(){dialogUntil=0;},blocked:()=>enabled&&started&&!ended&&(locked||!entered||!document.fullscreenElement),activate(){
  if(started||ended||!active())return;started=true;
  try{const raw=localStorage.getItem(logKey());if(raw){const old=JSON.parse(raw);events=Array.isArray(old.events)?old.events.slice(0,500):[];if(old.entered||old.locked){entered=true;locked=true;reason='reanudación de sesión supervisada';add(reason);}}}catch(e){locked=true;reason='registro local no disponible';}
  show();refresh();
 },end(){add('salida controlada');ended=true;hide();if(document.fullscreenElement)document.exitFullscreen?.().catch(()=>{});}};
}
