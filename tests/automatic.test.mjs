
import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {pilot} from '../audit/pilot-fixture.mjs';
import {curriculumText,batchRequest} from '../editorial/visual.mjs';
import {preflightAutomatic,runAutomaticProduction,draftModuleReports,buildAutomaticDraftZip,planFromSelectedCurricula,inspectModuleProduction,moduleProductionStamp,buildExamRosterZip,normalizeEdition,forkModuleEdition,reuseEditionMaterials,normalizeProgramming,programmingManualFields,programmingAiFields,programmingPrompt,acceptProgrammingNarrative,inspectProgramming,recordProgrammingAudit,decideProgrammingWarning,programmingHtml,programmingDocument,buildProgrammingPackage,legalSourceUrls,legalFresh,makeLegalSnapshot,inspectProduction} from '../editorial/production.mjs';
import {parseRoster,mergeRoster,gradeDelivery,appendRecord,evaluate} from '../editorial/gradebook.mjs';
import {assignExam} from '../editorial/exam.mjs';
import {generatePdf} from '../editorial/pdf.mjs';
import {generateDocx} from '../editorial/docx.mjs';

const settings={batchSize:2,minimum:1,quota:2,attempts:2,minutes:20,penalty:.25,passPercent:50,noRepeat:true};
const validate=x=>x;
const rules={moduleMin:50,raMin:50,ceMin:50,requiredCEPercent:0,requireAllRA:true,recovery:'best'};
function fixture(selected){
 const {m,u,portfolio}=pilot();
 const originals=structuredClone(u.editorialDocs);
 u.curriculum={module:m.module,source:m.sources,outcomes:portfolio.outcomes};
 Object.assign(u,curriculumText(u.curriculum),{activityCount:4,questionCount:8,selected:selected||u.selected,editorialDocs:[],practiceDocs:[],portfolioDocs:[],examDocs:[],production:{choices:{},reviews:{},contextReview:''},batch:null});
 m.gradeBook={plan:null,records:[]};
 if(u.selected.includes('grade'))m.gradeBook.plan=planFromSelectedCurricula(m,[],rules,60);
 let seq=0,calls=0,saves=0;
 const hooks={
  id:()=> 'auto-'+(++seq),now:()=> '2026-01-01T10:00:00Z',persist:async()=>{saves++},
  request:async(unit,t,prompt)=>{
   calls++;
   assert.ok(!prompt.includes('PERSONA_FICTICIA'));
   if(t.source==='editorial')return JSON.stringify(originals.find(r=>r.doc.type===t.id).doc);
   if(t.source==='practice'){
    const criteria=portfolio.outcomes.flatMap(r=>r.criteria);
    return JSON.stringify({schema:'fp360.practice.v1',module:m.module,unit:unit.unit,title:'Práctica ficticia',intro:'Resuelve.',criteria,questions:Array.from({length:4},(_,i)=>({id:'q'+i,kind:'choice',prompt:'Práctica '+i,criteria:[criteria[i%criteria.length].id],hint:'Pista',feedback:'Explicación',options:['A','B'],correct:0}))});
   }
   const req=batchRequest(unit.batch,m,unit);
   return JSON.stringify({schema:'fp360.batch.response.v1',request:req.id,items:req.slots.map((slot,i)=>t.source==='portfolio'?{...slot,kind:'choice',difficulty:'basic',prompt:'Actividad '+slot.id,points:5,options:['A','B'],correct:0}:{...slot,prompt:'Pregunta '+slot.id,options:['A','B','C','D'],correct:0})});
  }
 };
 return {m,u,hooks,calls:()=>calls,saves:()=>saves};
}

test('Producción automática completa: reutiliza HTML/SCORM, lotes, plan sin alumnos y ZIP sin aprobaciones ficticias',async()=>{
 const {m,u,hooks,calls,saves}=fixture();
 const result=await runAutomaticProduction(m,validate,settings,hooks);
 assert.equal(result.generated,11);assert.equal(result.reused,2);
 assert.equal(calls(),15);assert.ok(saves()>11);
 assert.equal(u.editorialDocs.length,8);assert.equal(u.practiceDocs.length,1);
 assert.equal(u.production.choices.practice,u.production.choices.scorm);
 assert.equal(u.portfolioDocs[0].doc.activities.length,4);assert.equal(u.examDocs[0].doc.questions.length,8);
 assert.deepEqual(u.production.reviews,{});assert.equal(u.production.contextReview,'');
 assert.equal((await inspectModuleProduction(m,validate))[0].report.complete,false);
 const reports=await draftModuleReports(m,validate);assert.equal(reports[0].report.complete,true);
 const stamp=moduleProductionStamp(reports);
 m.gradeBook=mergeRoster(m.gradeBook,parseRoster('A01;Grupo;PERSONA_FICTICIA'));
 assert.equal(moduleProductionStamp(await draftModuleReports(m,validate)),stamp,'El alta de alumnos no cambia los maestros');
 const pack=await buildAutomaticDraftZip(m,validate,async(x,t,aud)=>[{name:t.id+'/'+(aud==='profesorado'?'recurso_RESERVADO.txt':'recurso.txt'),data:JSON.stringify(t.record.doc)}]);
 const zip=await JSZip.loadAsync(pack.bytes);
 const manifest=JSON.parse(await zip.file('AUDITORIA.json').async('string'));assert.equal(manifest.reviewed,false);assert.equal(manifest.packages.length,2);
 for(const entry of manifest.packages){
  const bytes=await zip.file(entry.name).async('uint8array'),digest=await crypto.subtle.digest('SHA-256',bytes);
  assert.equal(Buffer.from(digest).toString('hex'),entry.sha256);
  const pkg=await JSZip.loadAsync(bytes),meta=JSON.parse(await pkg.file('MANIFIESTO.json').async('string'));
  const unitZip=await JSZip.loadAsync(await pkg.file(meta.units[0].file).async('uint8array'));
  assert.ok(!Object.keys(unitZip.files).some(p=>entry.audience==='alumnado'&&p.includes('RESERVADO')));
  if(entry.audience==='profesorado'){const grade=await unitZip.file('grade/recurso_RESERVADO.txt').async('string');assert.ok(!grade.includes('PERSONA_FICTICIA'));assert.ok(!grade.includes('students'));}
 }
 assert.deepEqual(u.production.reviews,{});
 const before=calls();await runAutomaticProduction(m,validate,settings,hooks);assert.equal(calls(),before);
});

test('Detención y reanudación: se conserva el último lote aceptado; no se repiten llamadas',async()=>{
 const {m,u,hooks,calls}=fixture(['portfolio']);
 let stop=false;const request=hooks.request;hooks.request=async(...args)=>{const response=await request(...args);stop=true;return response};hooks.stopped=()=>stop;
 await assert.rejects(()=>runAutomaticProduction(m,validate,settings,hooks),/detenida/);
 assert.equal(u.batch.items.length,2);assert.equal(u.portfolioDocs.length,0);assert.equal(calls(),1);
 stop=false;hooks.request=request;await runAutomaticProduction(m,validate,settings,hooks);
 assert.equal(calls(),2);assert.equal(u.batch,null);assert.equal(u.portfolioDocs[0].doc.activities.length,4);
});

test('Preflight: un banco insuficiente bloquea todas las peticiones antes de empezar',async()=>{
 const {m,u,hooks,calls}=fixture(['manual','test']);u.questionCount=1;
 await assert.rejects(()=>runAutomaticProduction(m,validate,settings,hooks),/Banco insuficiente/);assert.equal(calls(),0);
});

test('Cinco alumnos: entrega objetiva, examen, recuperación y plan existente sin envío a IA',async()=>{
 const {m,u,hooks}=fixture(['portfolio','test','grade']);
 await runAutomaticProduction(m,validate,settings,hooks);
 m.gradeBook=mergeRoster(m.gradeBook,parseRoster('codigo;grupo;nombre\nA01;Grupo;Ficticio uno\nA02;Grupo\nA03;Grupo\nA04;Grupo\nA05;Grupo'));
 const pf=u.portfolioDocs[0],bank=u.examDocs[0];
 const date='2026-01-01T10:00:00Z';
 for(const [i,s] of m.gradeBook.plan.students.entries()){
  if(i===4)continue;
  const e={schema:'fp360.portfolio.evidence.v1',version:pf.id,student:s.code,finished:true,answers:pf.doc.activities.map(a=>({id:a.id,value:i===3?1:0})),updated:date};
  let r=gradeDelivery(m,e,{kind:'portfolio'},'pf-'+i,date);assert.equal(r.pending,false);assert.equal(r.record.verification,'recalculated');m.gradeBook=appendRecord(m.gradeBook,r.record);
  const exam=assignExam(bank.doc,bank.id,s.code,1),delivery={schema:'fp360.portfolio.evidence.v1',version:exam.version,student:s.code,finished:true,answers:exam.questions.map(q=>({id:q.id,value:i===3?(q.correct+1)%q.options.length:q.correct})),updated:date};
  r=gradeDelivery(m,delivery,{kind:'exam',bankVersion:bank.id,attempt:1},'ex-'+i,date);m.gradeBook=appendRecord(m.gradeBook,r.record);
 }
 assert.equal(evaluate(m.gradeBook,'A01').percent,100);assert.equal(evaluate(m.gradeBook,'A04').percent,0);assert.equal(evaluate(m.gradeBook,'A05').percent,null);
 const before=m.gradeBook.records.length;
 m.gradeBook=mergeRoster(m.gradeBook,parseRoster('A01;Otro grupo;Ficticio actualizado'));assert.equal(m.gradeBook.records.length,before);assert.equal(m.gradeBook.plan.students.length,5);
});


test('Exámenes de grupo: bloquea banco no revisado y genera solo HTML individual sin nombres ni soluciones',async()=>{
 const {m,u,hooks}=fixture(['portfolio','test','grade']);
 await runAutomaticProduction(m,validate,settings,hooks);
 m.gradeBook=mergeRoster(m.gradeBook,parseRoster('A01;Grupo;PERSONA_FICTICIA_A\nA02;Grupo;PERSONA_FICTICIA_B'));
 const bank=u.examDocs[0],images={roles:{header:{data:'data:image/jpeg;base64,AA=='},footer:{data:'data:image/jpeg;base64,AA=='}}};
 await assert.rejects(()=>buildExamRosterZip(m,u.id,bank.id,1,'',['A01','A02'],images,validate),/aprueba/);
 // Explicit teacher approval is simulated only in the fixture.
 const {report}=(await draftModuleReports(m,validate))[0];
 u.production.contextReview=report.base;u.production.reviews=Object.fromEntries(report.tasks.map(t=>[t.id,t.stamp]));
 const pack=await buildExamRosterZip(m,u.id,bank.id,1,'',['A01','A02'],images,validate);
 const zip=await JSZip.loadAsync(pack.bytes),manifest=JSON.parse(await zip.file('ASIGNACIONES_RESERVADO.json').async('string'));
 assert.equal(manifest.entries.length,2);
 for(const entry of manifest.entries){
  const html=await zip.file(entry.file).async('string');
  assert.ok(html.includes(entry.student));assert.ok(!html.includes('PERSONA_FICTICIA'));
  assert.ok(!html.includes('"correct":'));assert.equal(entry.version,assignExam(bank.doc,bank.id,entry.student,1).version);
 }
 await assert.rejects(()=>buildExamRosterZip(m,u.id,bank.id,1,'',['DESCONOCIDO'],images,validate),/alumnado/);
});
test('Una respuesta abierta no se convierte automáticamente en cero',()=>{
 const {m,u,portfolio}=pilot(),e={schema:'fp360.portfolio.evidence.v1',version:u.portfolioDocs[0].id,student:'FICTICIO_1',finished:true,answers:portfolio.activities.map(a=>({id:a.id,value:a.kind==='open'?'Explicación del alumno':a.kind==='number'?String(a.answer):a.correct})),updated:'2026-01-01T10:00:00Z'};
 const r=gradeDelivery(m,e,{kind:'portfolio'},'r1',e.updated);
 assert.equal(r.pending,true);assert.equal(r.count,1);assert.equal(m.gradeBook.records.length,0);
});


test('Ediciones de distinto curso: copia selectiva, IDs nuevos y aislamiento de calificaciones',()=>{
 const {m,u,portfolio}=pilot();
 u.curriculum={module:m.module,source:m.sources,outcomes:portfolio.outcomes};Object.assign(u,curriculumText(u.curriculum));
 m.cycle='CFGM Gestión Administrativa';m.edition=normalizeEdition({academicYear:'2026/2027',label:'Grupo A'},m.id);
 const original=JSON.stringify(m);let n=0;const id=()=> 'edition-'+(++n);
 const copy=forkModuleEdition(m,{academicYear:'2027/2028',label:'Grupo A',materials:['editorialDocs','portfolioDocs'],originals:true,plan:true},id);
 assert.equal(copy.edition.parent,m.id);assert.equal(copy.edition.lineage,m.id);assert.notEqual(copy.id,m.id);assert.notEqual(copy.units[0].id,u.id);
 assert.equal(copy.units[0].editorialDocs.length,u.editorialDocs.length);
 assert.equal(copy.units[0].examDocs.length,0);assert.equal(copy.units[0].practiceDocs.length,0);
 assert.notEqual(copy.units[0].portfolioDocs[0].id,u.portfolioDocs[0].id);assert.deepEqual(copy.gradeBook.plan.students,[]);assert.deepEqual(copy.gradeBook.records,[]);
 assert.equal(copy.units[0].production.choices.portfolio,copy.units[0].portfolioDocs[0].id);assert.equal(copy.units[0].production.choices.exam,undefined);
 assert.deepEqual(copy.units[0].production.reviews,{});assert.equal(copy.approved,false);
 copy.units[0].editorialDocs[0].doc.title='Otro curso';assert.equal(JSON.stringify(m),original);
 const empty=forkModuleEdition(m,{academicYear:'2027/2028',label:'Grupo B',materials:[],originals:false,plan:false},id);
 assert.equal(empty.units[0].editorialDocs.length,0);assert.equal(empty.assetInventory,'');assert.equal(empty.gradeBook.plan,null);
 const imported=reuseEditionMaterials(m,u,empty,empty.units[0],['portfolioDocs'],id,validate);
 assert.equal(imported.added,1);assert.equal(empty.units[0].portfolioDocs.length,0);
 assert.notEqual(imported.unit.portfolioDocs[0].id,u.portfolioDocs[0].id);
 empty.units[0]=imported.unit;
 assert.equal(reuseEditionMaterials(m,u,empty,empty.units[0],['portfolioDocs'],id,validate).added,0);
 assert.throws(()=>normalizeEdition({academicYear:'2026/2028'},m.id),/consecutivos/);
});


test('Programación alineada con unidades e instrumentos: contraste oficial simulado, revisión e invalidación por cambios',async()=>{
 const {m,u,portfolio}=pilot();
 m.family='Administración y Gestión';m.cycle='Ciclo ficticio';m.territory='Canarias';m.edition={academicYear:'2026/2027',label:'Auditoría'};
 u.hours='96';u.curriculum={module:m.module,source:m.sources,outcomes:portfolio.outcomes};Object.assign(u,curriculumText(u.curriculum));
 const record={code:m.code,title:m.module,source:'Fuente curricular ficticia de prueba',outcomes:portfolio.outcomes,contents:['Contenidos ficticios'],hoursAnnual:96};
 const facts=Object.fromEntries(programmingManualFields.map(([id])=>[id,'Dato ficticio de auditoría']));
 facts.teacher='DOCENTE_FICTICIO_PRIVADO';facts.hours='96';facts.law='Referencia ficticia de prueba https://www.boe.es/buscar/act.php?id=BOE-A-2023-16889';facts.lawDate=new Date().toISOString().slice(0,10);
 m.programming={...normalizeProgramming(null),facts};
 let r=await inspectProduction(m,u,validate);u.production.contextReview=r.base;
 for(const t of r.tasks){r=await inspectProduction(m,u,validate);const current=r.tasks.find(x=>x.id===t.id);assert.ok(current.ready,t.title);u.production.reviews[t.id]=current.stamp;}
 const urls=legalSourceUrls(m,record);
 const pages=urls.map(url=>({url,title:'Página oficial simulada',text:'Contenido sintético de prueba. '.repeat(15),links:[]}));
 const snapshot=await makeLegalSnapshot(urls,pages);assert.ok(legalFresh(snapshot));
 assert.equal((await makeLegalSnapshot(urls,pages,new Date(Date.now()+1000).toISOString())).digest,snapshot.digest);
 await assert.rejects(()=>programmingPrompt(m,record),/normativa actualizada/);
 m.programming.legal=snapshot;m.programming.legalApproval=snapshot.digest;
 const req=await programmingPrompt(m,record);assert.ok(!req.prompt.includes('DOCENTE_FICTICIO_PRIVADO'));assert.ok(!req.prompt.includes('FICTICIO_1'));
 const sections=Object.fromEntries(programmingAiFields.map(([id])=>[id,'Redacción sintética para comprobación.']));
 m.programming=acceptProgrammingNarrative({schema:'fp360.programming.narrative.v1',sections},m.programming,req.basis,{method:'manual'});
 let report=await inspectProgramming(m,record,validate);
 assert.deepEqual(report.errors,[]);assert.equal(report.approved,false);assert.ok(report.pendingWarnings.length);
 m.programming.review=report.stamp;
 report=await inspectProgramming(m,record,validate);assert.equal(report.approved,false,'un aviso pendiente bloquea incluso con huella de aprobación');
 m.programming=recordProgrammingAudit(m.programming,report);
 assert.equal(m.programming.auditHistory.length,1);
 assert.throws(()=>decideProgrammingWarning(m.programming,report,'aviso ajeno','Justificación'),/aviso actual/);
 assert.throws(()=>decideProgrammingWarning(m.programming,report,report.warnings[0],' '),/razón concreta/);
 for(const w of report.warnings)m.programming=decideProgrammingWarning(m.programming,report,w,'Contraste ficticio documentado: '+w);
 report=await inspectProgramming(m,record,validate);assert.equal(report.pendingWarnings.length,0);assert.equal(report.approved,false);
 m.programming.review=report.stamp;
 report=await inspectProgramming(m,record,validate);assert.equal(report.approved,true);
 assert.match(programmingHtml(report),/Justificación docente/);assert.equal(report.history.length,1);
 const doc=programmingDocument(report);
 assert.ok(doc.sections.some(s=>s.title.includes('Ponderación')));
 assert.ok(doc.sections.some(s=>s.title.includes('Control de coherencia')));
 assert.ok(!JSON.stringify(doc).includes('FICTICIO_1'));
 assert.throws(()=>programmingDocument({...report,approved:false}),/no validada/);
 assert.throws(()=>programmingDocument({...report,pendingWarnings:['pendiente']}),/no validada/);
 assert.ok(generatePdf(doc,{}, {},{draft:true}).pages>=2);
 const word=await generateDocx(doc,{}, {},{draft:true});
 const wordZip=await JSZip.loadAsync(word.bytes);
 assert.match(await wordZip.file('word/document.xml').async('string'),/Justificación docente/);
 const motors={FP360PDF:{generatePdf:(d,c,i,o)=>{assert.equal(o.reviewedProgramming,true);return generatePdf(d,c,i,{draft:true});}},FP360DOCX:{generateDocx:(d,c,i,o)=>{assert.equal(o.reviewedProgramming,true);return generateDocx(d,c,i,{draft:true});}}};
 const pack=await buildProgrammingPackage(report,{}, {},motors),zip=await JSZip.loadAsync(pack.bytes);
 const manifest=JSON.parse(await zip.file('MANIFIESTO.json').async('string'));
 assert.equal(manifest.stamp,report.stamp);assert.equal(manifest.entries.length,4);assert.equal(manifest.institutionalApproval,false);
 assert.equal(Buffer.from(await zip.file('PROGRAMACION_REVISADA.pdf').async('uint8array')).subarray(0,5).toString(),'%PDF-');
 assert.ok(zip.file('PROGRAMACION_REVISADA.docx'));assert.ok(zip.file('PROGRAMACION_REVISADA.html'));assert.ok(zip.file('AUDITORIA_PROGRAMACION_RESERVADO.json'));
 await assert.rejects(()=>buildProgrammingPackage({...report,approved:false},{},{},motors),/no validada/);
 assert.match(programmingHtml(report),/Portafolio/);assert.match(programmingHtml(report),/Peso en módulo/);assert.ok(!JSON.stringify(report).includes('FICTICIO_1'));
 const changed=await makeLegalSnapshot(urls,pages.map((p,i)=>i===0?{...p,text:p.text+' Nueva disposición ficticia.'}:p));
 assert.notEqual(changed.digest,snapshot.digest);
 m.programming.legal=changed;report=await inspectProgramming(m,record,validate);assert.equal(report.approved,false);assert.ok(report.errors.some(x=>x.includes('Consulta normativa')));
 m.programming.legal=snapshot;u.hours='95';report=await inspectProgramming(m,record,validate);assert.ok(report.errors.some(x=>x.includes('suma de horas')));assert.equal(report.approved,false);assert.ok(report.pendingWarnings.length);assert.throws(()=>decideProgrammingWarning(m.programming,report,report.errors[0],'No se puede omitir'),/aviso actual/);m.programming=recordProgrammingAudit(m.programming,report);assert.equal(m.programming.auditHistory.length,2);
 u.hours='96';u.editorialDocs.find(x=>x.doc.type==='manual').doc.title='Maestro modificado';report=await inspectProgramming(m,record,validate);assert.ok(report.errors.some(x=>x.includes('revisión docente pendiente')));
 assert.equal(legalFresh({...snapshot,checkedAt:'2000-01-01T00:00:00Z'}),false);
 await assert.rejects(()=>makeLegalSnapshot(urls,pages.slice(1)),/incompleta/);
});
