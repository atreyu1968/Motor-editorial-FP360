import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {createBatch} from '../editorial/visual.mjs';
import {normalizeProduction,inspectProduction,packageTasks,buildProductionZip,nextProductionAction,parseAuditRules,formatAuditRules,inspectModuleProduction,moduleProductionStamp,buildModuleZip,nextModuleAction,planModuleProduction,normalizeApiLedger,apiLedgerSummary,prepareApiEntry,settleApiEntry,catalogueCoverage,availableApiProfiles,resolveAutomaticRoutes,normalizeFamilyCatalogue,normalizeCatalogueLibrary,importFamilyCatalogue,snapshotFamilyModule,normalizeCatalogueSnapshot} from '../editorial/production.mjs';
const mk=()=>{
 const m={id:'m',module:'M',sources:'Fuente contrastada',approved:true,identity:'existing',assetInventory:'Activos v1'};
 const doc=type=>({module:'M',unit:'U',type,title:type,criteria:[{id:'a',text:'CE literal'}],sections:[{criteria:['a'],blocks:[]}]});
 const u={id:'u',unit:'U',ra:'RA literal',ce:'CE literal',contents:'Contenido',selected:['manual','slides'],editorialDocs:['manual','guide','presentation'].map(type=>({id:type,created:'2026-01-01',doc:doc(type)})),production:normalizeProduction(undefined)};
 u.production.choices={manual:'manual',guide:'guide',presentation:'presentation'};
 return {m,u};
};
const validate=x=>x;
async function approve(m,u){
 let r=await inspectProduction(m,u,validate);u.production.contextReview=r.base;
 for(const t of r.tasks){r=await inspectProduction(m,u,validate);const current=r.tasks.find(x=>x.id===t.id);assert.ok(current.ready);u.production.reviews[t.id]=current.stamp}
 return inspectProduction(m,u,validate);
}
test('Dependencias, aprobación vinculada al contenido y cambios de contexto',async()=>{
 const {m,u}=mk();let r=await inspectProduction(m,u,validate);assert.equal(r.complete,false);
 u.production.contextReview=r.base;r=await inspectProduction(m,u,validate);assert.ok(r.tasks.find(t=>t.id==='manual').ready);assert.equal(r.tasks.find(t=>t.id==='presentation').ready,false);
 r=await approve(m,u);assert.equal(r.complete,true);
 u.editorialDocs[0].doc.title='Cambio';r=await inspectProduction(m,u,validate);assert.equal(r.complete,false);assert.equal(r.tasks.find(t=>t.id==='manual').approved,false);assert.equal(r.tasks.find(t=>t.id==='presentation').approved,false);
 r=await approve(m,u);m.assetInventory='Activos v2';r=await inspectProduction(m,u,validate);assert.equal(r.contextApproved,false);assert.equal(r.complete,false);
});
test('Versiones ausentes y CE no respaldados bloquean revisión',async()=>{
 const {m,u}=mk();u.production.choices.manual='no-existe';let r=await inspectProduction(m,u,validate);assert.equal(r.tasks[0].record,null);
 u.production.choices.manual='manual';u.editorialDocs[0].doc.criteria[0].text='Otro CE';r=await inspectProduction(m,u,validate);assert.match(r.tasks[0].error,/CE literales/);
});
test('ZIP separados, rutas restringidas y manifiesto sin registros privados',async()=>{
 const {m,u}=mk(),r=await approve(m,u);assert.deepEqual(packageTasks(r,'alumnado').map(t=>t.id),['manual','presentation']);assert.deepEqual(packageTasks(r,'profesorado').map(t=>t.id),['guide']);
 const z=await buildProductionZip(r,'alumnado',async t=>[{name:t.id+'/documento.pdf',data:'fixture'}]);
 const files=await JSZip.loadAsync(z.bytes);assert.ok(files.file('manual/documento.pdf'));assert.ok(!files.file('guide/documento.pdf'));
 assert.equal(JSON.parse(await files.file('MANIFIESTO.json').async('string')).entries.length,2);
 await assert.rejects(()=>buildProductionZip(r,'alumnado',async t=>[{name:t.id+'/maestro_RESERVADO.json',data:'x'}]),/reservado/);
 await assert.rejects(()=>buildProductionZip(r,'alumnado',async t=>[{name:t.id+'/../x',data:'x'}]),/Ruta/);
});
test('No permite paquetes parciales o contexto sin revisar',async()=>{const {m,u}=mk();const r=await inspectProduction(m,u,validate);assert.throws(()=>packageTasks(r,'alumnado'),/incompleta/);assert.throws(()=>normalizeProduction({choices:{fake:'x'}}));});

test('Itinerario: elige versiones existentes, respeta dependencias y no regenera aprobadas',async()=>{
 const {m,u}=mk();u.production.choices={};
 let r=await inspectProduction(m,u,validate);assert.equal(nextProductionAction(r).kind,'confirm-context');
 m.approved=false;r=await inspectProduction(m,u,validate);assert.equal(nextProductionAction(r).kind,'identity');
 m.approved=true;r=await inspectProduction(m,u,validate);u.production.contextReview=r.base;
 r=await inspectProduction(m,u,validate);assert.deepEqual([nextProductionAction(r).kind,nextProductionAction(r).task],['reuse','manual']);
 assert.deepEqual(r.tasks[0].compatible,['manual']);assert.deepEqual(u.production.choices,{});
 u.production.choices.manual='manual';r=await inspectProduction(m,u,validate);assert.equal(nextProductionAction(r).kind,'review');
 u.production.reviews.manual=r.tasks[0].stamp;r=await inspectProduction(m,u,validate);
 assert.deepEqual([nextProductionAction(r).kind,nextProductionAction(r).task],['reuse','guide']);
 u.production.choices.guide='guide';r=await inspectProduction(m,u,validate);u.production.reviews.guide=r.tasks.find(t=>t.id==='guide').stamp;
 u.editorialDocs=u.editorialDocs.filter(x=>x.id!=='presentation');
 r=await inspectProduction(m,u,validate);assert.deepEqual([nextProductionAction(r).kind,nextProductionAction(r).task],['generate','presentation']);
 u.editorialDocs.push({id:'new',created:'2026-01-02',doc:{...u.editorialDocs[0].doc,type:'presentation'}});
 r=await inspectProduction(m,u,validate);assert.equal(nextProductionAction(r).kind,'reuse');
 u.production.choices.presentation='new';r=await inspectProduction(m,u,validate);u.production.reviews.presentation=r.tasks.find(t=>t.id==='presentation').stamp;
 r=await inspectProduction(m,u,validate);assert.equal(nextProductionAction(r).kind,'complete');
 u.editorialDocs[0].doc.title='Cambio de manual';r=await inspectProduction(m,u,validate);assert.equal(nextProductionAction(r).task,'manual');assert.equal(nextProductionAction(r).kind,'review');
});
test('Itinerario no propone reutilizar una versión incompatible',async()=>{
 const {m,u}=mk();u.production.choices={};u.editorialDocs[0].doc.criteria[0].text='Otro criterio';
 let r=await inspectProduction(m,u,validate);u.production.contextReview=r.base;r=await inspectProduction(m,u,validate);
 assert.equal(r.tasks[0].compatible.length,0);assert.equal(nextProductionAction(r).kind,'generate');
});

test('Coherencia: detecta CE omitidos, datos literales contradictorios y bloquea ZIP',async()=>{
 const {m,u}=mk();u.curriculum={module:m.module,source:m.sources,outcomes:[{id:'RA1',text:'RA literal',criteria:[{id:'a',text:'CE literal'},{id:'b',text:'CE segundo'}]}]};
 u.ra='RA1 · RA literal';u.ce='a · CE literal\nb · CE segundo';
 u.editorialDocs[0].doc.sections[0].blocks=[{kind:'paragraph',text:'Compra 10/03/2026. IGIC 85 euros.'}];
 u.auditRules=parseAuditRules('manual | contiene | Fecha | 10/03/2026\nmanual | contiene | Cuota | 84 euros\nmanual | prohíbe | Cuota errónea | 85 euros');
 assert.deepEqual(parseAuditRules(formatAuditRules(u.auditRules)),u.auditRules);
 const r=await approve(m,u);
 assert.ok(r.audit.findings.some(f=>f.code==='curriculum-mismatch'&&f.task==='manual'));
 assert.equal(r.audit.findings.filter(f=>f.code==='literal-rule').length,2);
 assert.throws(()=>packageTasks(r,'alumnado'),/coherencia/);
 assert.equal(nextProductionAction(r).kind,'blocked');
 u.editorialDocs.forEach(v=>{v.doc.criteria.push({id:'b',text:'CE segundo'});v.doc.sections[0].criteria.push('b')});
 u.editorialDocs[0].doc.sections[0].blocks[0].text='Compra 10/03/2026. IGIC 84 euros.';
 const corrected=await approve(m,u);assert.equal(corrected.audit.errors,0);assert.equal(nextProductionAction(corrected).kind,'complete');
 u.auditRules[0].literal='11/03/2026';const changed=await inspectProduction(m,u,validate);assert.equal(changed.contextApproved,false);assert.equal(changed.audit.errors,1);
});
test('Coherencia: reglas no inspeccionan criterios como si fueran contenido',async()=>{
 const {m,u}=mk();u.auditRules=parseAuditRules('manual | contiene | Texto | CE literal\nmanual | prohíbe | No anticipar | 1284 euros');
 const r=await inspectProduction(m,u,validate);assert.equal(r.audit.findings.filter(f=>f.code==='literal-rule').length,1);
 assert.throws(()=>parseAuditRules('manual | contiene | Falta'));
 assert.throws(()=>parseAuditRules('grade | contiene | Nota | 10'));
});

test('Módulo: prevalidación de todas las unidades, aislamiento y huella de cada ZIP',async()=>{
 const {m,u}=mk(),v=structuredClone(u);v.id='u2';v.unit='U2';
 for(const r of v.editorialDocs)r.doc.unit=v.unit;
 m.units=[u,v];
 await approve(m,u);
 let reports=await inspectModuleProduction(m,validate),calls=0;
 const generate=async(x,t)=>{calls++;return [{name:t.id+'/documento.pdf',data:x.id+'-'+t.id}]};
 await assert.rejects(()=>buildModuleZip(reports,'alumnado',generate),/incompleta/);
 assert.equal(calls,0,'No debe renderizar una unidad antes de verificar todas');
 await approve(m,v);reports=await inspectModuleProduction(m,validate);
 const before=JSON.stringify(m),stamp=moduleProductionStamp(reports);
 for(const audience of ['alumnado','profesorado']){
  const z=await buildModuleZip(reports,audience,generate),outer=await JSZip.loadAsync(z.bytes);
  const manifest=JSON.parse(await outer.file('MANIFIESTO.json').async('string'));
  assert.equal(manifest.audience,audience);assert.equal(manifest.units.length,2);
  for(const entry of manifest.units){
   const bytes=await outer.file(entry.file).async('uint8array');
   assert.equal(bytes.length,entry.bytes);
   const digest=await globalThis.crypto.subtle.digest('SHA-256',bytes);
   assert.equal(Buffer.from(digest).toString('hex'),entry.sha256);
   const inner=await JSZip.loadAsync(bytes);
   assert.equal(!!inner.file('manual/documento.pdf'),audience==='alumnado');
   assert.equal(!!inner.file('guide/documento.pdf'),audience==='profesorado');
  }
 }
 assert.equal(JSON.stringify(m),before);
 v.editorialDocs[0].doc.title='Cambio posterior';
 assert.notEqual(moduleProductionStamp(await inspectModuleProduction(m,validate)),stamp);
 await assert.rejects(()=>buildModuleZip(reports,'alumnado',async t=>[{name:'manual/maestro_RESERVADO.json',data:'x'}]),/reservado/);
 v.id=u.id;await assert.rejects(()=>inspectModuleProduction(m,validate),/duplicado/);
});
test('Módulo: registra unidades sin recursos del destinatario y rechaza errores de coherencia',async()=>{
 const {m,u}=mk(),v=structuredClone(u);v.id='u2';v.unit='U2';v.selected=['plan'];
 v.editorialDocs=[{id:'p',created:'2026-01-01',doc:{...u.editorialDocs[0].doc,unit:v.unit,type:'unit_plan'}}];v.production.choices={unit_plan:'p'};
 m.units=[u,v];await approve(m,u);await approve(m,v);
 let reports=await inspectModuleProduction(m,validate);
 const z=await buildModuleZip(reports,'alumnado',async(x,t)=>[{name:t.id+'/documento.pdf',data:'fixture'}]);
 assert.equal(z.units[1].file,null);assert.equal(z.units[0].id,'u');
 u.auditRules=parseAuditRules('manual | contiene | Dato requerido | NO_EXISTE');
 await approve(m,u);reports=await inspectModuleProduction(m,validate);
 let calls=0;await assert.rejects(()=>buildModuleZip(reports,'alumnado',async()=>{calls++;return []}),/coherencia/);
 assert.equal(calls,0);
});


test('Itinerario de módulo: retoma primera unidad pendiente y respeta las revisiones',async()=>{
 const {m,u}=mk(),v=structuredClone(u);v.id='u2';v.unit='U2';
 for(const r of v.editorialDocs)r.doc.unit=v.unit;
 m.units=[u,v];
 const step=async()=>nextModuleAction(m,await inspectModuleProduction(m,validate));
 assert.equal((await step()).unitId,'u');
 await approve(m,u);
 assert.deepEqual([(await step()).unitId,(await step()).kind],['u2','confirm-context']);
 await approve(m,v);assert.equal((await step()).kind,'complete');
 u.auditRules=parseAuditRules('manual | contiene | Dato requerido | NO_EXISTE');
 await approve(m,u);
 assert.deepEqual([(await step()).unitId,(await step()).kind],['u','blocked']);
 const before=JSON.stringify(m);await step();assert.equal(JSON.stringify(m),before);
 assert.throws(()=>nextModuleAction(m,[]),/desactualizado/);
});
test('Itinerario de módulo: recupera lotes compatibles y detecta contexto modificado',async()=>{
 const {m,u}=mk();
 u.selected=['portfolio'];u.production=normalizeProduction(undefined);
 u.curriculum={module:m.module,source:m.sources,outcomes:[{id:'RA1',text:'RA literal',criteria:[{id:'a',text:'CE literal'}]}]};
 u.ra='RA1 · RA literal';u.ce='a · CE literal';u.scenario='Caso ficticio';
 m.units=[u];
 u.batch=createBatch(m,u,'portfolio',{count:2,minimum:1},1,'test-batch','Portafolio','Resuelve.');
 let r=await inspectProduction(m,u,validate);u.production.contextReview=r.base;
 let reports=await inspectModuleProduction(m,validate),step=nextModuleAction(m,reports);
 assert.equal(step.kind,'resume-batch');assert.deepEqual(step.batch,{accepted:0,target:2});
 u.contents='Contenido modificado';
 r=await inspectProduction(m,u,validate);u.production.contextReview=r.base;
 step=nextModuleAction(m,await inspectModuleProduction(m,validate));
 assert.equal(step.kind,'stale-batch');
});


test('Plan de producción: reutilización, cantidades y estimación no mutante',async()=>{
 const {m,u}=mk();m.units=[u];u.selected.push('portfolio','test','grade');
 u.activityCount=100;u.questionCount=300;u.slideCount=14;u.infoCount=9;
 delete u.production.choices.manual;
 const reports=await inspectModuleProduction(m,validate),before=JSON.stringify(m);
 const p=planModuleProduction(m,reports,20),tasks=p.units[0].tasks;
 assert.equal(tasks.find(t=>t.id==='manual').mode,'reuse');
 assert.equal(tasks.find(t=>t.id==='presentation').target,14);
 assert.equal(tasks.find(t=>t.id==='portfolio').requests,5);
 assert.equal(tasks.find(t=>t.id==='exam').requests,15);
 assert.equal(tasks.find(t=>t.id==='grade').mode,'local');
 assert.equal(p.totals.estimatedRequests,20);
 assert.equal(JSON.stringify(m),before);
 assert.throws(()=>planModuleProduction(m,reports,0),/lote/);
 assert.equal(planModuleProduction(m,reports,10).totals.estimatedRequests,40);
});
test('Plan de producción: respeta la sesión de lotes y avisa si queda obsoleta',async()=>{
 const {m,u}=mk();m.units=[u];u.selected=['portfolio'];u.production=normalizeProduction(undefined);
 u.curriculum={module:m.module,source:m.sources,outcomes:[{id:'RA1',text:'RA literal',criteria:[{id:'a',text:'CE literal'}]}]};
 u.ra='RA1 · RA literal';u.ce='a · CE literal';u.scenario='Caso ficticio';
 u.activityCount=12;
 u.batch=createBatch(m,u,'portfolio',{count:12,minimum:1},3,'plan-batch','Portafolio','Resuelve.');
 let p=planModuleProduction(m,await inspectModuleProduction(m,validate),20);
 assert.equal(p.totals.estimatedRequests,4);
 u.contents='Cambio de contexto';
 p=planModuleProduction(m,await inspectModuleProduction(m,validate),20);
 assert.equal(p.totals.unestimated,1);assert.equal(p.units[0].tasks[0].requests,null);
});


test('Consumo API: tarifas, tokens, duplicados y límite de peticiones',async()=>{
 const l=normalizeApiLedger({limit:2,budget:10,rates:[{provider:'OpenAI',model:'fixture',input:2,output:8}],entries:[]});
 const request={id:'req1',unitId:'u',provider:'OpenAI',model:'fixture',source:'generation',prompt:'Contenido privado de ejemplo',maxTokens:1024,date:'2026-01-01T00:00:00Z'};
 const p=await prepareApiEntry(l,request);
 assert.equal(p.duplicate,false);assert.equal(p.next.entries[0].status,'pending');
 assert.ok(!JSON.stringify(p.next).includes(request.prompt));assert.equal(l.entries.length,0);
 const next=settleApiEntry(p.next,'req1',{inputTokens:1000,outputTokens:500,totalTokens:1500},p.rate);
 assert.equal(apiLedgerSummary(next).knownCost,0.006);
 const second=await prepareApiEntry(next,{...request,id:'req2',source:'review'});
 assert.equal(second.duplicate,true);
 const failed=settleApiEntry(second.next,'req2',null,second.rate);
 assert.equal(apiLedgerSummary(failed).unknown,1);
 assert.equal(apiLedgerSummary(failed).requests,2);
 await assert.rejects(()=>prepareApiEntry(failed,{...request,id:'req3'}),/Límite/);
});
test('Consumo API: no estima categorías incompletas ni confunde coste desconocido con cero',async()=>{
 const base=normalizeApiLedger({limit:0,budget:0.001,rates:[{provider:'Gemini',model:'fixture',input:1,output:5}],entries:[]});
 const req={id:'r1',unitId:'u',provider:'Gemini',model:'fixture',source:'generation',prompt:'JSON',maxTokens:1000,date:'2026-01-01T00:00:00Z'};
 const p=await prepareApiEntry(base,req);
 const partial=settleApiEntry(p.next,'r1',{inputTokens:100,outputTokens:100,totalTokens:300},p.rate);
 assert.equal(partial.entries[0].cost,null);
 assert.equal(apiLedgerSummary(partial).unknown,1);
 const q=await prepareApiEntry(partial,{...req,id:'r2'});
 const full=settleApiEntry(q.next,'r2',{inputTokens:1000,outputTokens:1000,totalTokens:2000},q.rate);
 await assert.rejects(()=>prepareApiEntry(full,{...req,id:'r3'}),/Umbral/);
 assert.equal(normalizeApiLedger(undefined).entries.length,0);
 assert.throws(()=>normalizeApiLedger({...base,limit:-1}),/inválido/);
});


test('Cobertura curricular: solo cuenta fichas vigentes y textos literales, no confunde repetición con cobertura',()=>{
 const record={code:'0441',title:'Técnica Contable',hoursAnnual:96,outcomes:[{id:'RA1',text:'Resultado literal',criteria:[{id:'RA1.a',text:'Criterio A'},{id:'RA1.b',text:'Criterio B'},{id:'RA1.c',text:'Criterio C'}]}]};
 const m={module:'Técnica Contable',sources:'Fuente oficial',units:[]};
 const unit=(id,criteria,hours)=>{const outcomes=[{id:'RA1',text:'Resultado literal',criteria}];return {id,unit:id,hours,curriculum:{module:m.module,source:m.sources,outcomes},ra:'RA1 · Resultado literal',ce:criteria.map(c=>c.id+' · '+c.text).join('\n')};};
 m.units=[unit('u1',[record.outcomes[0].criteria[0]],20),unit('u2',[record.outcomes[0].criteria[0],record.outcomes[0].criteria[1]],30),unit('u3',[{id:'RA1.c',text:'Alterado'}],10),{id:'u4',unit:'Sin ficha',hours:''}];
 const before=JSON.stringify(m),r=catalogueCoverage(m,record);
 assert.equal(r.total,3);assert.equal(r.assigned,2);assert.equal(r.unassigned,1);assert.equal(r.repeated,1);assert.equal(r.hours,60);assert.equal(r.issues.length,2);
 assert.equal(r.ras[0].criteria[0].units.length,2);
 assert.equal(JSON.stringify(m),before);
 m.sources='Nueva fuente';
 assert.equal(catalogueCoverage(m,record).assigned,0);
 assert.equal(catalogueCoverage(m,{...record,raHours:{RA1:20}}).partial,true);
});


test('Anthropic: consumo ordinario y precio especial de caché',async()=>{
 const base=normalizeApiLedger({limit:3,budget:10,rates:[{provider:'Anthropic',model:'claude-fixture',input:3,output:15}],entries:[]});
 const req={id:'claude-1',unitId:'u',provider:'Anthropic',model:'claude-fixture',source:'generation',prompt:'Datos ficticios',maxTokens:1024,date:'2026-01-01T00:00:00Z'};
 const p=await prepareApiEntry(base,req);
 const full=settleApiEntry(p.next,req.id,{inputTokens:1000,outputTokens:1000,totalTokens:2000,specialPricing:false},p.rate);
 assert.ok(Math.abs(apiLedgerSummary(full).knownCost-0.018)<1e-10);
 const q=await prepareApiEntry(full,{...req,id:'claude-2',source:'review'});
 const cached=settleApiEntry(q.next,'claude-2',{inputTokens:3000,outputTokens:1000,totalTokens:4000,specialPricing:true},q.rate);
 assert.equal(cached.entries[1].cost,null);assert.equal(apiLedgerSummary(cached).unknown,1);
 assert.equal(apiLedgerSummary(cached).total,6000);
});


test('Qwen y Kimi: perfiles independientes, registro de consumo y caché',async()=>{
 for(const provider of ['Qwen','Kimi']){
  const base=normalizeApiLedger({limit:3,budget:10,rates:[{provider,model:'fixture',input:2,output:8}],entries:[]});
  const req={id:'req-1',unitId:'u',provider,model:'fixture',source:'generation',prompt:'Datos ficticios JSON',maxTokens:1024,date:'2026-01-01T00:00:00Z'};
  const p=await prepareApiEntry(base,req);
  const full=settleApiEntry(p.next,req.id,{inputTokens:1000,outputTokens:1000,totalTokens:2000,specialPricing:false},p.rate);
  assert.ok(Math.abs(apiLedgerSummary(full).knownCost-0.01)<1e-10);
  const q=await prepareApiEntry(full,{...req,id:'req-2',source:'review'});
  const cached=settleApiEntry(q.next,'req-2',{inputTokens:3000,outputTokens:1000,totalTokens:4000,specialPricing:true},q.rate);
  assert.equal(cached.entries[1].cost,null);assert.equal(apiLedgerSummary(cached).unknown,1);
 }
});


test('Orquestador: cero, una o varias API disponibles, sin proveedores no configurados',()=>{
 const profiles=[{provider:'OpenAI',model:'gpt-fixture',configured:true},{provider:'DeepSeek',model:'deepseek-fixture',configured:true},{provider:'Anthropic',model:'claude-fixture',configured:false},{provider:'Qwen',model:'qwen-fixture',configured:true,unavailable:true},{provider:'Kimi',model:'kimi-fixture',configured:false}];
 const tasks=[{id:'manual',title:'Manual',mode:'generate',requests:1},{id:'exam',title:'Banco',mode:'generate',requests:15},{id:'grade',title:'Calificación',mode:'local',requests:0},{id:'guide',title:'Guía',mode:'reuse',requests:0}];
 const plan={units:[{tasks}]};
 assert.deepEqual(availableApiProfiles(profiles).map(p=>p.provider),['OpenAI','DeepSeek']);
 assert.deepEqual(resolveAutomaticRoutes([], 'single','',{}, {units:[{tasks:tasks.slice(2)}]}).providers,[]);
 assert.throws(()=>resolveAutomaticRoutes([], 'smart','OpenAI',{},plan),/accesible/);
 const single=resolveAutomaticRoutes(profiles.slice(0,1),'smart','OpenAI',{},plan);
 assert.deepEqual(single.providers,['OpenAI']);assert.equal(single.estimates.OpenAI.requests,16);
 const smart=resolveAutomaticRoutes(profiles,'smart','OpenAI',{},plan);
 assert.equal(smart.routes.manual.provider,'OpenAI');assert.equal(smart.routes.exam.provider,'DeepSeek');assert.equal(smart.routes.grade,undefined);assert.equal(smart.routes.guide,undefined);
 const manual=resolveAutomaticRoutes(profiles,'manual','OpenAI',{exam:'OpenAI',manual:'DeepSeek'},plan);
 assert.equal(manual.routes.manual.provider,'DeepSeek');assert.equal(manual.routes.exam.provider,'OpenAI');
 assert.throws(()=>resolveAutomaticRoutes(profiles,'manual','OpenAI',{exam:'Qwen'},plan),/no está configurada/);
 assert.throws(()=>resolveAutomaticRoutes(profiles,'manual','OpenAI',{manual:'Anthropic'},plan),/no está configurada/);
 const budget={limit:0,budget:20,entries:[],rates:[{provider:'OpenAI',model:'gpt-fixture',input:1,output:2}]};
 assert.deepEqual(resolveAutomaticRoutes(profiles,'smart','OpenAI',{},plan,budget).providers,['OpenAI']);
 assert.throws(()=>resolveAutomaticRoutes(profiles,'manual','OpenAI',{exam:'DeepSeek'},plan,budget),/Falta tarifa/);
 assert.ok(!JSON.stringify(smart).includes('apiKey'));
});


const familyFixture=()=>({schema:'fp360.curriculum.family.v1',id:'fixture-family-r1',family:'Familia ficticia',revision:'Revisión ficticia 1',territory:'Canarias',regional:'Referencia autonómica ficticia',cycles:[{id:'fixture-cycle',title:'Ciclo ficticio',modules:[{code:'0001',title:'Módulo ficticio',source:'Fuente ficticia de prueba',year:'1.º',hoursAnnual:96,contents:['Contenido de prueba'],outcomes:[{id:'RA1',text:'Resultado ficticio',criteria:[{id:'RA1.a',text:'Criterio ficticio'}]}]}]}]});
test('Biblioteca curricular multi-familia: preferencia, revisión inmutable y copia por proyecto',()=>{
 const f=familyFixture(),cat=normalizeFamilyCatalogue(f),lib=importFamilyCatalogue(null,f);
 assert.equal(lib.defaultId,'adg');const pinned=normalizeCatalogueLibrary({...lib,defaultId:cat.id});
 assert.deepEqual(normalizeCatalogueLibrary(JSON.parse(JSON.stringify(pinned))),pinned);
 const snap=snapshotFamilyModule(cat,cat.cycles[0],cat.cycles[0].modules[0]);
 assert.deepEqual(normalizeCatalogueSnapshot(JSON.parse(JSON.stringify(snap))),snap);
 f.cycles[0].modules[0].outcomes[0].criteria[0].text='Modificado';
 assert.throws(()=>importFamilyCatalogue(pinned,f),/Ya existe/);
 f.id='fixture-family-r2';f.revision='Revisión ficticia 2';
 const newer=importFamilyCatalogue(pinned,f);
 assert.equal(newer.catalogues.length,2);assert.equal(newer.defaultId,cat.id);
 assert.equal(snap.record.outcomes[0].criteria[0].text,'Criterio ficticio');
 assert.equal(importFamilyCatalogue(newer,cat).catalogues.length,2);
 const bundled=importFamilyCatalogue(null,newer);assert.equal(bundled.catalogues.length,2);
 assert.throws(()=>normalizeCatalogueLibrary({...newer,defaultId:'unknown'}),/predeterminado/);
});
test('Catálogos externos: rechaza módulos sin CE, IDs repetidos, horas y campos de esquema inválidos',()=>{
 let f=familyFixture();f.cycles[0].modules[0].outcomes[0].criteria=[];assert.throws(()=>normalizeFamilyCatalogue(f));
 f=familyFixture();f.cycles[0].modules[0].outcomes[0].criteria.push({id:'RA1.a',text:'Otro'});assert.throws(()=>normalizeFamilyCatalogue(f));
 f=familyFixture();f.cycles[0].modules.push(structuredClone(f.cycles[0].modules[0]));assert.throws(()=>normalizeFamilyCatalogue(f),/duplicado/);
 f=familyFixture();f.cycles[0].modules[0].hoursAnnual=-1;assert.throws(()=>normalizeFamilyCatalogue(f),/Horas/);
 f=familyFixture();f.id='adg';assert.throws(()=>normalizeFamilyCatalogue(f),/reservado/);
});
