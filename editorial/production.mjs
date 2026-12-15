import JSZip from 'jszip';
import {validatePractice} from './practice.mjs';
import {validatePortfolio,coverage} from './portfolio.mjs';
import {validateBank,bankCoverage} from './exam.mjs';
import {validatePlanForModule} from './gradebook.mjs';
const definitions=[
 ['unit_plan','plan','Ficha curricular','editorial','profesorado',[]],
 ['manual','manual','Manual del alumnado','editorial','alumnado',['unit_plan']],
 ['guide','manual','Guía docente','editorial','profesorado',['manual']],
 ['presentation','slides','Presentación','editorial','alumnado',['manual']],
 ['infographic','info','Infografías','editorial','alumnado',['manual']],
 ['activities','activities','Cuaderno de actividades','editorial','alumnado',['manual']],
 ['solutions','activities','Solucionario','editorial','profesorado',['activities']],
 ['case','case','Supuesto profesional','editorial','alumnado',['manual']],
 ['practice','html','Práctica HTML','practice','alumnado',['manual']],
 ['scorm','scorm','Práctica SCORM 1.2','practice','alumnado',['manual']],
 ['portfolio','portfolio','Portafolio evaluable','portfolio','both',['activities']],
 ['exam','test','Banco reservado de preguntas','exam','profesorado',['manual']],
 ['grade','grade','Plan de evaluación del módulo','grade','profesorado',['portfolio','exam']]
].map(([id,resource,title,source,audience,deps])=>({id,resource,title,source,audience,deps}));
const known=new Set(definitions.map(d=>d.id));
const validId=s=>typeof s==='string'&&/^[A-Za-z0-9_.-]{1,100}$/.test(s);
const own=(o,k)=>Object.hasOwn(o,k);
export function normalizeProduction(raw){
 if(raw===undefined)return {choices:{},reviews:{},contextReview:''};
 if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).some(k=>!['choices','reviews','contextReview'].includes(k)))throw Error('Registro de producción inválido');
 const choices={},reviews={};
 for(const [k,v] of Object.entries(raw.choices||{})){if(!known.has(k)||!validId(v))throw Error('Selección de versión inválida');choices[k]=v}
 for(const [k,v] of Object.entries(raw.reviews||{})){if(!known.has(k)||typeof v!=='string'||!/^[a-f0-9]{64}$/.test(v))throw Error('Revisión inválida');reviews[k]=v}
 const contextReview=raw.contextReview||'';if(typeof contextReview!=='string'||!/^([a-f0-9]{64})?$/.test(contextReview))throw Error('Revisión de contexto inválida');
 return {choices,reviews,contextReview};
}
const pick=(o,keys)=>Object.fromEntries(keys.map(k=>[k,o[k]??null]));
const moduleFields=['id','family','cycle','module','code','year','territory','sources','assessment','audience','identity','assets','approved','assetInventory','margin','vertical','cell','cellV','boxPad','font','style'];
const unitFields=['id','unit','hours','ra','ce','contents','scenario','constraints','extras','activityCount','slideCount','infoCount','questionCount','selected'];
async function hash(v){
 if(!globalThis.crypto?.subtle)throw Error('No hay SHA-256 disponible en este entorno.');
 const a=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(v)));
 return Array.from(new Uint8Array(a),x=>x.toString(16).padStart(2,'0')).join('');
}
const matches=(doc,m,u)=>doc&&doc.module===String(m.module).trim()&&doc.unit===String(u.unit).trim();
function versions(d,m,u){
 const collection=d.source==='editorial'?u.editorialDocs:d.source==='practice'?u.practiceDocs:d.source==='portfolio'?u.portfolioDocs:d.source==='exam'?u.examDocs:[];
 return (collection||[]).filter(r=>matches(r.doc,m,u)&&(d.source!=='editorial'||r.doc.type===d.id));
}
function validateSelected(d,r,m,u,validateEditorial){
 if(d.source==='grade'){
  const p=m.gradeBook?.plan;validatePlanForModule(p,m);
  if(!p.outcomes.some(ra=>ra.criteria.some(c=>c.slots.some(s=>s.unit===String(u.unit).trim()))))throw Error('El plan no incluye esta unidad.');
  // Roster and results must never be copied into an editorial package.
  return {id:'plan',doc:{module:p.module,rules:p.rules,outcomes:p.outcomes}};
 }
 if(!r)throw Error('Selecciona una versión guardada.');
 if(!matches(r.doc,m,u))throw Error('Módulo/unidad no coinciden.');
 if(d.source==='editorial'){
  validateEditorial(r.doc);if(!r.doc.criteria.length)throw Error('Sin CE declarados.');
  if(r.doc.criteria.some(c=>!String(u.ce||'').includes(c.text)))throw Error('Contrasta los CE literales con la unidad.');
  const used=new Set(r.doc.sections.flatMap(s=>s.criteria||[]));
  if(r.doc.criteria.some(c=>!used.has(c.id)))throw Error('CE declarado sin sección vinculada.');
 }
 if(d.source==='practice'){
  validatePractice(r.doc);if(!r.doc.criteria.length||r.doc.criteria.some(c=>!String(u.ce||'').includes(c.text)||!r.doc.questions.some(q=>q.criteria.includes(c.id))))throw Error('CE sin respaldo literal o sin actividad.');
 }
 if(d.source==='portfolio'){
  validatePortfolio(r.doc);if(coverage(r.doc).some(c=>!c.covered||!String(u.ce||'').includes(c.text))||r.doc.outcomes.some(ra=>!String(u.ra||'').includes(ra.text)))throw Error('Cobertura o referencia RA/CE insuficiente.');
 }
 if(d.source==='exam'){
  validateBank(r.doc);if(bankCoverage(r.doc).some(c=>!c.ok)||r.doc.criteria.some(c=>!String(u.ce||'').includes(c.text)))throw Error('Cuotas o referencia CE insuficiente.');
 }
 return r;
}
export async function inspectProduction(m,u,validateEditorial){
 const p=normalizeProduction(u.production),selected=definitions.filter(d=>(u.selected||[]).includes(d.resource));
 const base=await hash([pick(m,moduleFields),pick(u,unitFields)]);
 const contextReady=!!String(m.module||'').trim()&&!!String(u.unit||'').trim()&&!!String(m.sources||'').trim()&&!!String(u.ra||'').trim()&&!!String(u.ce||'').trim()&&!!String(u.contents||'').trim();
 const contextApproved=contextReady&&p.contextReview===base;
 const identityReady=!!m.approved&&m.identity!=='ask'&&!!String(m.assetInventory||'').trim();
 const tasks=[];
 for(const d of selected){
  const options=versions(d,m,u),chosen=options.find(r=>r.id===p.choices[d.id]);
  const compatible=options.filter(r=>{try{validateSelected(d,r,m,u,validateEditorial);return true}catch{return false}}).map(r=>r.id);
  let record=null,error='';
  try{record=validateSelected(d,chosen,m,u,validateEditorial)}catch(e){error=e.message||String(e)}
  const deps=[...new Set(['unit_plan',...d.deps])].filter(k=>k!==d.id&&selected.some(s=>s.id===k));
  // Dependencies are earlier in the declared sequence.
  const upstream=deps.map(k=>tasks.find(t=>t.id===k));
  const ready=contextApproved&&identityReady&&!error&&upstream.every(t=>t?.approved);
  const stamp=record?await hash([base,d.id,record.id,record.doc,upstream.map(t=>t?.stamp||null)]):'';
  const approved=ready&&!!stamp&&p.reviews[d.id]===stamp;
  const status=approved?'revisado':!record?'pendiente':!ready?'bloqueado':p.reviews[d.id]?'desactualizado':'por revisar';
  tasks.push({...d,options:options.map(r=>({id:r.id,title:r.doc.title,created:r.created})),compatible,record,stamp,approved,ready,status,error,deps});
 }
 return {base,contextReady,contextApproved,identityReady,tasks,complete:selected.length>0&&contextApproved&&identityReady&&tasks.every(t=>t.approved)};
}
export function packageTasks(report,audience){
 if(!['alumnado','profesorado'].includes(audience))throw Error('Destinatario inválido');
 if(!report.complete)throw Error('Producción incompleta o revisiones desactualizadas.');
 return report.tasks.filter(t=>t.audience===audience||t.audience==='both'||(audience==='profesorado'&&['practice','scorm'].includes(t.id)));
}
export async function buildProductionZip(report,audience,generate){
 const tasks=packageTasks(report,audience),zip=new JSZip(),entries=[],seen=new Set();let total=0;
 for(const t of tasks){
  const files=await generate(t,audience);
  if(!Array.isArray(files)||!files.length)throw Error('Sin archivos para '+t.title);
  for(const f of files){
   if(typeof f.name!=='string'||!/^[A-Za-z0-9_-]+\/[A-Za-z0-9_.-]+$/.test(f.name)||f.name.includes('..')||seen.has(f.name))throw Error('Ruta inválida o repetida.');
   if(audience==='alumnado'&&(/RESERVADO|profesorado|maestro|solucionario|banco/i.test(f.name)||/\.json$/i.test(f.name)))throw Error('Archivo reservado en paquete del alumnado.');
   const bytes=typeof f.data==='string'?new TextEncoder().encode(f.data):f.data instanceof ArrayBuffer?new Uint8Array(f.data):f.data;
   if(!(bytes instanceof Uint8Array)||!bytes.byteLength)throw Error('Archivo vacío o inválido.');
   total+=bytes.byteLength;if(total>48*1024*1024)throw Error('Paquete superior a 48 MiB. Exporta los recursos individualmente.');
   seen.add(f.name);zip.file(f.name,bytes);entries.push({file:f.name,resource:t.id,version:t.record.id,bytes:bytes.byteLength});
  }
 }
 if(!entries.length)throw Error('No hay materiales seleccionados para este destinatario.');
 zip.file('MANIFIESTO.json',JSON.stringify({schema:'fp360.production.package.v1',audience,entries,visualReview:'pendiente de comprobar archivos exportados',warning:'Revisión docente de los archivos finales obligatoria.'},null,2));
 zip.file('LEEME.txt','Motor Editorial FP360 — '+audience.toUpperCase()+'\nMateriales para revisión final. Comprueba visualmente PDF, DOCX, PPTX e infografías; realiza un piloto de HTML/SCORM. Las prácticas formativas incluyen soluciones accesibles en el código. Los portafolios no autentican autoría. Los exámenes individualizados se generan en su taller. No se incluyen entregas ni calificaciones de alumnos.\n');
 const bytes=await zip.generateAsync({type:'arraybuffer',compression:'DEFLATE'});
 if(bytes.byteLength>48*1024*1024)throw Error('ZIP superior a 48 MiB.');
 return {bytes,entries};
}

// Shared by the Windows application and the real-browser integration audit.
export async function renderProductionTask(t,aud,config,images,motors){
 if(!['alumnado','profesorado'].includes(aud)||!(t.audience===aud||t.audience==='both'||(aud==='profesorado'&&['practice','scorm'].includes(t.id))))throw Error('Destinatario incompatible con el material.');
   const d=t.record.doc,id=t.record.id,folder=t.id;
   const file=(name,data)=>({name:folder+'/'+name,data});
   if(t.source==='editorial'){
    if(t.id==='presentation')return [file('presentacion.pptx',(await motors.FP360PPTX.generatePptx(d,config,images,{draft:false})).bytes)];
    if(t.id==='infographic')return [file('infografias.zip',(await motors.FP360INFO.generateInfographicPack(d,config,images,{draft:false})).bytes)];
    const pdf=motors.FP360PDF.generatePdf(d,config,images,{draft:false}),docx=await motors.FP360DOCX.generateDocx(d,config,images,{draft:false});
    return [file('documento.pdf',pdf.bytes),file('documento.docx',docx.bytes)];
   }
   if(t.source==='practice'){
    if(aud==='profesorado')return [file('maestro_RESERVADO.json',JSON.stringify({version:id,doc:d},null,2))];
    const scorm=t.id==='scorm';return [file(scorm?'SCORM.zip':'practica.html',(await motors.FP360PRACTICE.generatePractice(d,id,images,{scorm,draft:false})).bytes)];
   }
   if(t.source==='portfolio')return aud==='profesorado'?[file('maestro_RESERVADO.json',JSON.stringify({version:id,doc:d},null,2))]:[file('portafolio.html',motors.FP360PORTFOLIO.buildPortfolioHtml(d,id,images,false))];
   if(t.source==='exam')return [file('banco_RESERVADO.json',JSON.stringify({version:id,doc:d},null,2))];
   if(t.source==='grade')return [file('reglas_RESERVADO.json',JSON.stringify({schema:'fp360.production.grade-rules.v1',...d},null,2))];
   throw Error('Material no admitido.');
}

// The sequential workflow is derived from the same authoritative report as ZIP export.
// It never writes an approval or chooses a version implicitly.
export function nextProductionAction(report){
 const done=report.tasks.filter(t=>t.approved).length,total=report.tasks.length;
 const next=(kind,label,task=null)=>({kind,label,task,done,total});
 if(!total)return next('selection','Selecciona los materiales que necesita esta unidad.');
 if(!report.contextReady)return next('context','Completa módulo, fuentes, unidad y referencias curriculares.');
 if(!report.identityReady)return next('identity','Revisa y aprueba la identidad y los originales gráficos.');
 if(!report.contextApproved)return next('confirm-context','Contrasta y confirma el contexto de producción.');
 if(report.complete)return next('complete','Unidad revisada. Genera los paquetes correspondientes.');
 const t=report.tasks.find(t=>!t.approved);
 if(!t)return next('blocked','Actualiza la matriz de producción.');
 if(t.deps.some(id=>!report.tasks.find(x=>x.id===id)?.approved))return next('blocked','Revisa las dependencias antes de continuar.',t.id);
 if(t.source==='grade'&&!t.record)return next('grade','Configura el plan de evaluación del módulo.',t.id);
 if(!t.record&&t.compatible.length)return next('reuse','Selecciona una versión compatible ya guardada: '+t.title,t.id);
 if(!t.record)return next('generate','Prepara o completa el material: '+t.title,t.id);
 if(t.ready)return next('review','Revisa la versión seleccionada: '+t.title,t.id);
 return next('blocked','Comprueba el estado de '+t.title,t.id);
}
