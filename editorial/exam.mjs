import {buildStudentHtml,evidenceRules} from './portfolio.mjs';
export const SCHEMA='fp360.exam.bank.v1';
const err=s=>{throw Error(s)};
const own=(o,k)=>Object.hasOwn(o,k);
function exact(o,ks){if(!o||typeof o!=='object'||Array.isArray(o)||Object.keys(o).length!==ks.length||ks.some(k=>!own(o,k)))err('Campos inválidos: '+ks.join(', '))}
function text(v,max){if(typeof v!=='string'||!v.trim()||v.length>max||/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(v))err('Texto inválido');return v}
function id(v){if(typeof v!=='string'||!/^[A-Za-z0-9_.-]{1,60}$/.test(v))err('Identificador inválido');return v}
function list(v,min,max){if(!Array.isArray(v)||v.length<min||v.length>max)err('Número de elementos inválido');return v}
function num(v,min,max,integer=false){if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max||(integer&&!Number.isInteger(v)))err('Valor numérico fuera de límites');return v}
export const objectiveKinds=Object.freeze({choice:'Elección única',boolean:'Verdadero/falso',multi:'Selección múltiple',number:'Cálculo o resultado numérico',order:'Ordenar pasos',matching:'Relacionar elementos',short:'Respuesta breve exacta'});
const norm=v=>v.normalize('NFKC').trim().toLocaleLowerCase('es').replace(/\s+/g,' ');
function uniqueTexts(v,min=2,max=12){list(v,min,max).forEach(x=>text(x,1000));if(new Set(v.map(norm)).size!==v.length)err('Elementos duplicados');}
function indices(v,n,min,max,unique=true){list(v,min,max).forEach(i=>num(i,0,n-1,true));if(unique&&new Set(v).size!==v.length)err('Índices repetidos');}
function validateQuestion(q){
 const base=['id','ce','prompt'],k=q.kind||'choice',keys=own(q,'kind')?[...base,'kind']:base;
 if(!own(objectiveKinds,k))err('Tipo objetivo no admitido');
 if(k==='choice'||k==='boolean'){
  exact(q,[...keys,'options','correct']);uniqueTexts(q.options,2,k==='boolean'?2:6);num(q.correct,0,q.options.length-1,true);
 }else if(k==='multi'){
  exact(q,[...keys,'options','correct']);uniqueTexts(q.options,3,8);indices(q.correct,q.options.length,2,q.options.length-1);
 }else if(k==='number'){
  exact(q,[...keys,'answer','tolerance','unit']);num(q.answer,-1e12,1e12);num(q.tolerance,0,1e12);if(typeof q.unit!=='string'||q.unit.length>80||/[\u0000-\u001f]/.test(q.unit))err('Unidad inválida');
 }else if(k==='order'){
  exact(q,[...keys,'options','correct']);uniqueTexts(q.options,3,10);indices(q.correct,q.options.length,q.options.length,q.options.length);
 }else if(k==='matching'){
  exact(q,[...keys,'left','right','correct']);uniqueTexts(q.left,2,10);uniqueTexts(q.right,q.left.length,q.left.length);indices(q.correct,q.right.length,q.left.length,q.left.length);
 }else{
  exact(q,[...keys,'accepted']);uniqueTexts(q.accepted,1,12);if(q.accepted.some(x=>x.length>250))err('Respuesta breve demasiado extensa');
 }
}
export function validateBank(d){
 exact(d,['schema','module','unit','title','policy','criteria','questions']);
 if(d.schema!==SCHEMA)err('Versión no admitida');
 for(const k of ['module','unit','title'])text(d[k],250);
 const p=d.policy;exact(p,['attempts','minutes','penalty','passPercent','noRepeat']);
 num(p.attempts,1,10,true);num(p.minutes,1,480,true);num(p.penalty,0,1);num(p.passPercent,0,100);
 if(typeof p.noRepeat!=='boolean')err('noRepeat debe ser booleano');
 const ce=new Set(),ids=new Set(),prompts=new Set();
 for(const c of list(d.criteria,1,120)){exact(c,['ra','id','text','perAttempt']);id(c.ra);id(c.id);text(c.text,3000);num(c.perAttempt,1,100,true);if(ce.has(c.id))err('CE duplicado');ce.add(c.id)}
 if(d.criteria.reduce((s,c)=>s+c.perAttempt,0)>200)err('Máximo 200 preguntas por intento');
 for(const q of list(d.questions,1,1500)){
  validateQuestion(q);id(q.id);if(ids.has(q.id))err('Pregunta duplicada');ids.add(q.id);
  if(!ce.has(q.ce))err('CE desconocido');text(q.prompt,5000);
  const key=q.prompt.normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ');if(prompts.has(key))err('Enunciado duplicado');prompts.add(key);

 }
 if(new TextEncoder().encode(JSON.stringify(d)).length>2*1024*1024)err('Banco superior a 2 MiB');
 return d;
}
export function parseBank(raw){
 if(typeof raw!=='string'||raw.length>4*1024*1024||new TextEncoder().encode(raw).length>4*1024*1024)err('Entrada demasiado grande');
 const s=raw.trim(),f=s.match(/^\x60\x60\x60(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n\x60\x60\x60$/i);return validateBank(JSON.parse(f?f[1]:s));
}
export function bankCoverage(d){
 validateBank(d);return d.criteria.map(c=>{const available=d.questions.filter(q=>q.ce===c.id).length,required=c.perAttempt*(d.policy.noRepeat?d.policy.attempts:1);return {ra:c.ra,ce:c.id,available,required,perAttempt:c.perAttempt,ok:available>=required}});
}
// Deterministic non-cryptographic shuffling. A teacher must retain the immutable bank version.
function hash(s){let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619)}return h>>>0}
function shuffle(items,seed){const a=[...items];let x=hash(seed)||1;for(let i=a.length-1;i>0;i--){x^=x<<13;x^=x>>>17;x^=x<<5;const j=(x>>>0)%(i+1);[a[i],a[j]]=[a[j],a[i]]}return a}
export function objectiveVariety(d){
 validateBank(d);const counts={};for(const q of d.questions){const k=q.kind||'choice';counts[k]=(counts[k]||0)+1;}
 return {types:Object.keys(counts).length,counts,questions:d.questions.length};
}
// Interleave types within each CE before slicing the deterministic attempts.
// Single-format legacy banks retain the previous ordering and fingerprints.
function mixedPool(items,seed){
 const pool=shuffle(items,seed),groups=new Map();
 for(const q of pool){const k=q.kind||'choice';if(!groups.has(k))groups.set(k,[]);groups.get(k).push(q);}
 if(groups.size<2)return pool;
 const result=[];while(result.length<pool.length)for(const g of groups.values())if(g.length)result.push(g.shift());return result;
}
export function assignExam(d,bankVersion,student,attempt,scope=''){
 validateBank(d);id(bankVersion);if(typeof student!=='string'||!/^[A-Za-z0-9_-]{1,40}$/.test(student))err('Código de alumno inválido');
 num(attempt,1,d.policy.attempts,true);
 if(scope!==''&&!d.criteria.some(c=>c.id===scope))err('CE de recuperación desconocido');
 const selected=d.criteria.filter(c=>!scope||c.id===scope),coverage=bankCoverage(d);
 if(coverage.some(c=>(!scope||c.ce===scope)&&!c.ok))err('Banco insuficiente para las cuotas y los intentos configurados');
 const seed=JSON.stringify([bankVersion,student,scope]),chosen=[];
 for(const c of selected){
  const pool=mixedPool(d.questions.filter(q=>q.ce===c.id),seed+'|'+c.id+(d.policy.noRepeat?'':'|'+attempt));
  const offset=d.policy.noRepeat?(attempt-1)*c.perAttempt:0;
  chosen.push(...pool.slice(offset,offset+c.perAttempt));
 }
 const ordered=shuffle(chosen,seed+'|order|'+attempt);
 const mapped=ordered.map(q=>{
  const k=q.kind||'choice',base={id:q.id,ce:q.ce,kind:k==='boolean'?'choice':k,difficulty:'intermediate',prompt:q.prompt,points:1};
  if(k==='number')return {...base,answer:q.answer,tolerance:q.tolerance,unit:q.unit};
  if(k==='short')return {...base,accepted:[...q.accepted]};
  if(k==='matching'){const order=shuffle(q.right.map((_,i)=>i),seed+'|options|'+attempt+'|'+q.id);return {...base,left:[...q.left],right:order.map(i=>q.right[i]),correct:q.correct.map(i=>order.indexOf(i))};}
  const order=shuffle(q.options.map((_,i)=>i),seed+'|options|'+attempt+'|'+q.id);
  return {...base,options:order.map(i=>q.options[i]),correct:Array.isArray(q.correct)?q.correct.map(i=>order.indexOf(i)):order.indexOf(q.correct)};
 });
 const fingerprint=JSON.stringify([bankVersion,student,scope,attempt,d.policy,mapped]);
 const version='exam-'+hash(fingerprint).toString(16).padStart(8,'0')+'-'+hash('FP360|'+fingerprint.split('').reverse().join('')).toString(16).padStart(8,'0');
 const pub={schema:'fp360.portfolio.student.v1',version,module:d.module,unit:d.unit,title:d.title+' · Intento '+attempt+(scope?' · Recuperación '+scope:''),assignedStudent:student,allowBlank:true,instructions:'Tiempo orientativo: '+d.policy.minutes+' minutos (control del docente). Acierto: +1; error: −'+d.policy.penalty+'; blanco: 0. Umbral: '+d.policy.passPercent+' %. Cada actividad se corrige como una unidad completa, sin puntuación parcial. No se muestra la nota ni las soluciones. Entrega el JSON finalizado.',activities:mapped.map(({correct,answer,tolerance,accepted,...q})=>q)};
 return {version,bankVersion,student,attempt,scope,pub,questions:mapped};
}
export function gradeExam(d,bankVersion,student,attempt,scope,e){
 const a=assignExam(d,bankVersion,student,attempt,scope),R=evidenceRules();R.check(e,a.pub);
 if(e.student!==student||!e.finished)err('Entrega no finalizada o código incorrecto');
 const items=a.questions.map((q,i)=>{const v=e.answers[i].value,ok=v!==null&&(q.kind==='number'?Math.abs(R.number(v)-q.answer)<=q.tolerance+Number.EPSILON*Math.max(1,Math.abs(q.answer))*4:q.kind==='short'?q.accepted.some(x=>norm(x)===norm(v)):q.kind==='multi'?v.length===q.correct.length&&q.correct.every(x=>v.includes(x)):['order','matching'].includes(q.kind)?v.length===q.correct.length&&q.correct.every((x,j)=>v[j]===x):v===q.correct),incident=e.invalidated?.find(x=>x.id===q.id),kind=incident?'invalidated':v===null?'blank':ok?'correct':'wrong';return {id:q.id,ce:q.ce,result:kind,points:kind==='correct'?1:kind==='wrong'?-d.policy.penalty:0,...(incident?{invalidation:incident}:{})}});
 function sum(rows){const correct=rows.filter(x=>x.result==='correct').length,wrong=rows.filter(x=>x.result==='wrong').length,invalidated=rows.filter(x=>x.result==='invalidated').length,blank=rows.length-correct-wrong-invalidated,raw=correct-wrong*d.policy.penalty;
  const percent=rows.length?Math.round(10000*Math.max(0,raw)/rows.length)/100:null;
  return {count:rows.length,correct,wrong,blank,...(invalidated?{invalidated}:{}),raw,percent,passed:percent===null?null:Math.max(0,raw)*100/rows.length+1e-10>=d.policy.passPercent}}
 const criteria=d.criteria.filter(c=>items.some(i=>i.ce===c.id)).map(c=>({ra:c.ra,ce:c.id,...sum(items.filter(i=>i.ce===c.id))}));
 const outcomes=[...new Set(criteria.map(c=>c.ra))].map(ra=>({ra,...sum(items.filter(i=>criteria.some(c=>c.ra===ra&&c.ce===i.ce)))}));
 return {schema:'fp360.exam.report.v1',bankVersion,version:a.version,student,attempt,scope,module:d.module,unit:d.unit,policy:d.policy,items,criteria,outcomes,summary:sum(items),status:'REVISIÓN DOCENTE PENDIENTE',warning:'El tiempo, intentos y autoría requieren supervisión. No es una calificación oficial ni aplica ponderaciones de programación.'};
}
export function buildExamHtml(d,bankVersion,student,attempt,scope,images={},draft=true,session=null){
 return buildStudentHtml(assignExam(d,bankVersion,student,attempt,scope).pub,images,draft,session);
}
