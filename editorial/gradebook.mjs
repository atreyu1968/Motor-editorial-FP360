import {validatePortfolio,coverage,assess} from './portfolio.mjs';
import {assignExam,gradeExam} from './exam.mjs';
const fail=s=>{throw Error(s)};
function obj(v,keys){if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==keys.length||keys.some(k=>!Object.hasOwn(v,k)))fail('Campos inválidos: '+keys.join(', '))}
function list(v,min,max){if(!Array.isArray(v)||v.length<min||v.length>max)fail('Cantidad inválida');return v}
function str(v,max){if(typeof v!=='string'||!v.trim()||v.length>max||/[\u0000-\u001f]/.test(v))fail('Texto inválido');return v}
function code(v){if(typeof v!=='string'||!/^[A-Za-z0-9_-]{1,40}$/.test(v))fail('Código de alumno inválido');return v}
function id(v){if(typeof v!=='string'||!/^[A-Za-z0-9_.-]{1,100}$/.test(v))fail('Identificador inválido');return v}
function num(v,min,max){if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)fail('Número inválido');return v}
const round=v=>Math.round(v*100)/100;
function weights(a){for(const x of a)num(x.weight,.01,100);if(Math.abs(a.reduce((s,x)=>s+x.weight,0)-100)>1e-7)fail('Las ponderaciones de cada nivel deben sumar 100')}
export function validatePlan(p){
 obj(p,['schema','module','students','rules','outcomes']);if(p.schema!=='fp360.grade.plan.v1')fail('Esquema no admitido');str(p.module,250);
 const students=new Set();for(const s of list(p.students,0,500)){obj(s,['code','group',...(Object.hasOwn(s||{},'name')?['name']:[])]);code(s.code);str(s.group,100);if(Object.hasOwn(s,'name'))str(s.name,200);if(students.has(s.code))fail('Código repetido');students.add(s.code)}
 const r=p.rules;obj(r,['moduleMin','raMin','ceMin','requiredCEPercent','requireAllRA','recovery']);
 for(const k of ['moduleMin','raMin','ceMin','requiredCEPercent'])num(r[k],0,100);
 if(typeof r.requireAllRA!=='boolean'||!['best','latest'].includes(r.recovery))fail('Recuperación inválida');
 const ras=new Set(),ces=new Set();weights(list(p.outcomes,1,30));
 for(const ra of p.outcomes){obj(ra,['id','text','weight','criteria']);id(ra.id);str(ra.text,3000);if(ras.has(ra.id))fail('RA duplicado');ras.add(ra.id);weights(list(ra.criteria,1,120));
 for(const c of ra.criteria){obj(c,['id','text','weight','slots']);id(c.id);str(c.text,3000);if(ces.has(c.id))fail('CE duplicado');ces.add(c.id);weights(list(c.slots,1,30));const keys=new Set();
 for(const s of c.slots){obj(s,['unit','kind','weight']);str(s.unit,250);if(!['portfolio','exam'].includes(s.kind))fail('Instrumento inválido');const k=JSON.stringify([s.unit,s.kind]);if(keys.has(k))fail('Instrumento repetido');keys.add(k)}
 }}
 if(ces.size>240)fail('Máximo 240 CE');return p;
}
export function validatePlanForModule(p,m){validatePlan(p);if(p.module!==String(m.module).trim())fail('Módulo no coincide');const names=m.units.map(u=>String(u.unit).trim());for(const r of p.outcomes)for(const c of r.criteria)for(const s of c.slots)if(names.filter(n=>n===s.unit).length!==1)fail('Unidad inexistente o ambigua: '+s.unit);return p}
export function emptyBook(){return {plan:null,records:[]}}
function validRecord(r){
 obj(r,['id','kind','source','version','student','unit','attempt','scope','imported','scores',...(Object.hasOwn(r||{},'verification')?['verification']:[])]);
 if(Object.hasOwn(r,'verification')&&!['recalculated','report-only'].includes(r.verification))fail('Estado de contraste inválido');
 id(r.id);id(r.source);id(r.version);code(r.student);str(r.unit,250);
 if(!['portfolio','exam'].includes(r.kind)||!Number.isInteger(r.attempt)||r.attempt<0||r.attempt>10||typeof r.scope!=='string'||r.scope.length>60||typeof r.imported!=='string'||!Number.isFinite(Date.parse(r.imported)))fail('Registro inválido');
 if(r.kind==='portfolio'&&(r.attempt!==0||r.scope!==''||r.source!==r.version))fail('Origen inválido');
 if(r.kind==='exam'&&r.attempt<1)fail('Intento inválido');
 const seen=new Set();for(const c of list(r.scores,1,240)){obj(c,['ra','ce','text','percent']);id(c.ra);id(c.ce);str(c.text,3000);num(c.percent,0,100);if(seen.has(c.ce))fail('CE repetido');seen.add(c.ce)}return r;
}
export function normalizeBook(b){if(b===undefined)return emptyBook();obj(b,['plan','records']);if(b.plan!==null)validatePlan(b.plan);const seen=new Set();for(const r of list(b.records,0,5000)){validRecord(r);if(seen.has(r.id))fail('Registro duplicado');seen.add(r.id)}return b}
export function recordFromReport(report,m,recordId,imported){
 if(!report||typeof report!=='object')fail('Informe inválido');
 const kind=report.schema==='fp360.portfolio.report.v1'?'portfolio':report.schema==='fp360.exam.report.v1'?'exam':fail('Formato no admitido');
 code(report.student);if(report.module!==String(m.module).trim())fail('Informe de otro módulo');
 const source=kind==='portfolio'?report.version:report.bankVersion;id(source);id(report.version);
 const docs=m.units.flatMap(u=>((kind==='portfolio'?u.portfolioDocs:u.examDocs)||[]).filter(r=>r.id===source).map(r=>({u,r})));
 if(docs.length!==1)fail('No se encuentra una versión única del maestro original');
 const {u,r}=docs[0],d=r.doc;if(report.unit!==d.unit||d.unit!==String(u.unit).trim()||d.module!==report.module)fail('Unidad o maestro no coinciden');
 let scores,attempt=0,scope='';
 if(kind==='portfolio'){
 validatePortfolio(d);if(coverage(d).some(c=>!c.covered))fail('Cobertura insuficiente');
 if(!Array.isArray(report.items)||report.items.length!==d.activities.length)fail('Actividades incompatibles');
 const items=d.activities.map((a,i)=>{const v=report.items[i];if(!v||v.id!==a.id||v.ce!==a.ce||v.kind!==a.kind||v.max!==a.points||v.pending!==false)fail('Actividad pendiente o incompatible: '+a.id);num(v.points,0,a.points);
 if(v.invalidation){if(v.points!==0||v.invalidation.id!==a.id||!['salida de pantalla completa','cambio de pestaña o ventana oculta'].includes(v.invalidation.reason)||typeof v.invalidation.at!=='string'||!Number.isFinite(Date.parse(v.invalidation.at)))fail('Invalidación incompatible');}else if(a.kind==='open'){if(!a.rubric.some(l=>l.points===v.points)||typeof v.comment!=='string'||!v.comment.trim())fail('Rúbrica inválida')}else if(v.points!==0&&v.points!==a.points)fail('Puntuación objetiva inválida');
 return {ce:a.ce,points:v.points,max:a.points}});
 scores=d.outcomes.flatMap(ra=>ra.criteria.map(c=>{const rows=items.filter(a=>a.ce===c.id);return {ra:ra.id,ce:c.id,text:c.text,percent:round(100*rows.reduce((s,a)=>s+a.points,0)/rows.reduce((s,a)=>s+a.max,0))}}));
 }else{
 attempt=report.attempt;scope=report.scope;if(typeof scope!=='string')fail('Ámbito inválido');
 const a=assignExam(d,source,report.student,attempt,scope);
 if(a.version!==report.version||!Array.isArray(report.items)||report.items.length!==a.questions.length)fail('Asignación incompatible');
 const items=a.questions.map((q,i)=>{const v=report.items[i];if(!v||v.id!==q.id||v.ce!==q.ce||!['correct','wrong','blank','invalidated'].includes(v.result))fail('Pregunta incompatible');const points=v.result==='correct'?1:v.result==='wrong'?-d.policy.penalty:0;if(v.points!==points)fail('Penalización incompatible');if(v.result==='invalidated'&&(!v.invalidation||v.invalidation.id!==q.id||!['salida de pantalla completa','cambio de pestaña o ventana oculta'].includes(v.invalidation.reason)||typeof v.invalidation.at!=='string'||!Number.isFinite(Date.parse(v.invalidation.at))))fail('Invalidación incompatible');return {ce:q.ce,result:v.result}});
 scores=d.criteria.filter(c=>items.some(i=>i.ce===c.id)).map(c=>{const rows=items.filter(i=>i.ce===c.id);return {ra:c.ra,ce:c.id,text:c.text,percent:round(100*Math.max(0,rows.filter(i=>i.result==='correct').length-rows.filter(i=>i.result==='wrong').length*d.policy.penalty)/rows.length)}});
 }
 if(!Array.isArray(report.criteria)||report.criteria.length!==scores.length)fail('Totales CE incompatibles');
 for(const s of scores){const a=report.criteria.filter(c=>c.ce===s.ce&&c.ra===s.ra);if(a.length!==1||typeof a[0].percent!=='number'||!Number.isFinite(a[0].percent)||Math.abs(a[0].percent-s.percent)>1e-7)fail('Total CE no coincide: '+s.ce)}
 return validRecord({id:recordId,kind,source,version:report.version,student:report.student,unit:d.unit,attempt,scope,imported,scores,verification:'report-only'});
}
// Compare against the actual delivery. Open answers still require human judgment.
export function recordFromEvidence(report,m,evidence,recordId,imported){
 const record=recordFromReport(report,m,recordId,imported);
 if(!evidence||evidence.student!==record.student||evidence.version!==record.version)fail('Entrega de otro alumno o versión');
 const master=m.units.flatMap(u=>((record.kind==='portfolio'?u.portfolioDocs:u.examDocs)||[]).filter(r=>r.id===record.source))[0].doc;
 let recalculated;
 if(record.kind==='portfolio'){
  const manual=Object.fromEntries(report.items.filter(i=>i.kind==='open'&&!i.invalidation).map(i=>[i.id,{points:i.points,comment:i.comment}]));
  recalculated=assess(master,record.source,evidence,manual);
 }else recalculated=gradeExam(master,record.source,record.student,record.attempt,record.scope,evidence);
 // Compare every expected field, not just totals; property order is irrelevant.
 const same=(a,b)=>a===b||(a!==null&&b!==null&&typeof a==='object'&&typeof b==='object'&&Array.isArray(a)===Array.isArray(b)&&Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.hasOwn(b,k)&&same(a[k],b[k])));
 for(const k of ['items','criteria','outcomes','summary',...(record.kind==='exam'?['policy']:[])])if(!same(recalculated[k],report[k]))fail('El informe no coincide con la entrega original: '+k);
 return validRecord({...record,verification:'recalculated'});
}
export function evidenceKey(e){
 if(!e||e.schema!=='fp360.portfolio.evidence.v1')fail('Formato de entrega desconocido');
 id(e.version);code(e.student);if(e.finished!==true)fail('Entrega no finalizada');
 return JSON.stringify([e.version,e.student]);
}
export function indexEvidence(deliveries){
 const index=new Map(),duplicates=new Set();
 for(const e of deliveries){const key=evidenceKey(e);if(index.has(key))duplicates.add(key);index.set(key,e)}
 return {get(report){const key=JSON.stringify([report.version,report.student]);if(duplicates.has(key))fail('Varias entregas para el mismo alumno y versión; selecciona solo la definitiva');return index.get(key)}};
}
const assignment=r=>JSON.stringify([r.kind,r.source,r.version,r.student]);
export function appendRecord(book,r){normalizeBook(book);validRecord(r);if(!book.plan||!book.plan.students.some(s=>s.code===r.student))fail('Alumno no incluido');if(book.records.length>=5000)fail('Límite de informes');if(book.records.some(a=>a.id===r.id))fail('ID repetido');const old=book.records.filter(a=>assignment(a)===assignment(r));if(old.length){const prior=old.at(-1);if(prior.verification==='recalculated'&&r.verification!=='recalculated')fail('No se puede sustituir una entrega contrastada por un informe sin entrega');if(JSON.stringify(prior.scores)===JSON.stringify(r.scores)&&(prior.verification||'report-only')===(r.verification||'report-only'))fail('Informe ya registrado');}return {...book,records:[...book.records,r]}}
export function evaluate(book,student){
 normalizeBook(book);const p=book.plan;if(!p)fail('Configura el plan');const who=p.students.find(s=>s.code===student);if(!who)fail('Alumno no incluido');
 const seen=new Map();book.records.forEach((r,order)=>{if(r.student===student)seen.set(assignment(r),{r,order})});const records=[...seen.values()];
 const outcomes=p.outcomes.map(ra=>{const criteria=ra.criteria.map(c=>{
 const slots=c.slots.map(slot=>{const candidates=records.filter(({r})=>r.kind===slot.kind&&r.unit===slot.unit).flatMap(({r,order})=>r.scores.filter(v=>v.ra===ra.id&&v.ce===c.id&&v.text===c.text).map(v=>({record:r.id,percent:v.percent,source:r.source,attempt:r.attempt,scope:r.scope,verification:r.verification||'report-only',order})));candidates.sort((a,b)=>p.rules.recovery==='best'?b.percent-a.percent||b.order-a.order:b.order-a.order);return {...slot,selected:candidates[0]||null}});
 const percent=slots.some(s=>!s.selected)?null:slots.reduce((s,v)=>s+v.selected.percent*v.weight/100,0);return {id:c.id,weight:c.weight,percent,passed:percent===null?null:percent+1e-9>=p.rules.ceMin,slots}});
 const percent=criteria.some(c=>c.percent===null)?null:criteria.reduce((s,c)=>s+c.percent*c.weight/100,0);return {id:ra.id,weight:ra.weight,criteria,percent,passed:percent===null?null:percent+1e-9>=p.rules.raMin}});
 const ce=outcomes.flatMap(r=>r.criteria),pending=ce.filter(c=>c.percent===null).length,passedCE=ce.filter(c=>c.passed===true).length,coverage=100*passedCE/ce.length,percent=pending?null:outcomes.reduce((s,r)=>s+r.percent*r.weight/100,0);
 const passed=pending?null:percent+1e-9>=p.rules.moduleMin&&coverage+1e-9>=p.rules.requiredCEPercent&&(!p.rules.requireAllRA||outcomes.every(r=>r.passed));
 return {student,group:who.group,outcomes,pending,passedCE,totalCE:ce.length,coverage,percent,passed};
}
const csvCell=x=>{let s=String(x??'');if(/^\s*[=+\-@]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'};
export function exportCsv(book){
 normalizeBook(book);if(!book.plan)fail('Falta plan');
 const rows=[['Grupo','Código','RA','CE','Resultado CE (%)','Resultado RA (%)','Módulo (%)','CE superados','CE totales','Estado','Evidencias seleccionadas','Contraste de evidencias']];
 const fmt=n=>n===null?'':round(n).toFixed(2).replace('.',',');
 for(const s of book.plan.students){const g=evaluate(book,s.code);for(const r of g.outcomes)for(const c of r.criteria)rows.push([g.group,g.student,r.id,c.id,fmt(c.percent),fmt(r.percent),fmt(g.percent),g.passedCE,g.totalCE,g.passed===null?'PENDIENTE':g.passed?'PROPUESTA SUPERADO':'PROPUESTA NO SUPERADO',c.slots.map(v=>v.selected?.record||'PENDIENTE').join(' | '),c.slots.map(v=>!v.selected?'PENDIENTE':v.selected.verification==='recalculated'?'CONTRASTADA':'SOLO INFORME').join(' | ')])}
 return '\uFEFF'+rows.map(r=>r.map(csvCell).join(';')).join('\r\n');
}


// Local roster, identified by stable codes. Preserve records and other students.
export function parseRoster(text){
 if(typeof text!=='string'||text.length>250000)fail('Listado demasiado grande');
 const students=[],seen=new Set();
 for(const [i,line] of text.replace(/^\uFEFF/,'').split(/\r?\n/).entries()){
  if(!line.trim())continue;
  const cells=line.split(';').map(x=>x.trim());
  if(i===0&&/^(c[oó]digo|cial|code)$/i.test(cells[0])&&/^grupo$/i.test(cells[1]||''))continue;
  if(cells.length<2||cells.length>3)fail('Línea '+(i+1)+': código;grupo;nombre opcional');
  const [c,g,n]=cells;code(c);str(g,100);if(n)str(n,200);
  if(seen.has(c))fail('Código repetido: '+c);seen.add(c);
  students.push({code:c,group:g,...(n?{name:n}:{})});
 }
 if(!students.length||students.length>500)fail('Introduce entre 1 y 500 alumnos');
 return students;
}
export function mergeRoster(book,students){
 normalizeBook(book);if(!book.plan)fail('Confirma primero el plan de evaluación');
 const map=new Map(book.plan.students.map(s=>[s.code,s]));
 for(const s of students)map.set(s.code,{...map.get(s.code),...s});
 const plan=validatePlan({...book.plan,students:[...map.values()]});
 return normalizeBook({...book,plan});
}


// Grade the actual finalised delivery against its local master.
// Free-text answers require a rubric review; do not turn pending marks into zero.
export function gradeDelivery(m,evidence,{kind,bankVersion,attempt,scope='',manual={}},recordId,imported){
 evidenceKey(evidence);
 const plan=m.gradeBook?.plan;validatePlanForModule(plan,m);
 if(!plan.students.some(s=>s.code===evidence.student))fail('Alumno no incorporado: '+evidence.student);
 let report;
 if(kind==='portfolio'){
  const docs=m.units.flatMap(u=>(u.portfolioDocs||[]).filter(r=>r.id===evidence.version));
  if(docs.length!==1)fail('No se encuentra una versión única del portafolio.');
  const d=docs[0];report=assess(d.doc,d.id,evidence,manual);
  if(report.summary.pending)return {pending:true,student:evidence.student,unit:d.doc.unit,version:d.id,count:report.summary.pending};
 }else if(kind==='exam'){
  const docs=m.units.flatMap(u=>(u.examDocs||[]).filter(r=>r.id===bankVersion));
  if(docs.length!==1)fail('No se encuentra una versión única del banco.');
  report=gradeExam(docs[0].doc,bankVersion,evidence.student,attempt,scope,evidence);
 }else fail('Instrumento no admitido.');
 const record=recordFromEvidence(report,m,evidence,recordId,imported);
 for(const score of record.scores){
  const c=plan.outcomes.find(r=>r.id===score.ra)?.criteria.find(c=>c.id===score.ce&&c.text===score.text);
  if(!c||!c.slots.some(s=>s.unit===record.unit&&s.kind===record.kind))fail('Evidencia no prevista en el plan: '+score.ce);
 }
 return {pending:false,record,report};
}
