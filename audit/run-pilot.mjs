import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import {chromium} from 'playwright';
import JSZip from 'jszip';
import {pilot} from './pilot-fixture.mjs';

const root=path.resolve('frontend'),out=path.resolve('audit-output');
await fs.mkdir(out,{recursive:true});
const server=http.createServer(async(req,res)=>{
 try{
  const pathname=new URL(req.url,'http://127.0.0.1').pathname;
  const name=pathname==='/'?'index.html':pathname.slice(1);
  if(!/^[a-zA-Z0-9_.-]+$/.test(name))throw Error('Invalid path');
  const data=name==='blank.html'?Buffer.from('<!doctype html><title>Pilot</title>'):await fs.readFile(path.join(root,name));
  res.writeHead(200,{'Content-Type':name.endsWith('.js')?'application/javascript':'text/html; charset=utf-8'});res.end(data);
 }catch(e){res.writeHead(404);res.end('Not found')}
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const browser=await chromium.launch({headless:true});
const checks=[],errors=[];
try{
 const page=await browser.newPage({acceptDownloads:true});
 page.on('pageerror',e=>{errors.push(e.message);console.error('Error de interfaz:',e.message)});
 await page.goto('http://127.0.0.1:'+server.address().port+'/');
 await page.waitForFunction(()=>typeof validateEditorial==='function'&&window.FP360PRODUCTION&&window.FP360REVIEW);
 assert.equal(await page.locator('#prodRows').count(),1);
 assert.equal(await page.locator('#rvRows').count(),1);
 checks.push('Carga de la interfaz y motores en Chromium');

 await page.setViewportSize({width:1366,height:850});
 const nav=page.locator('#workspaceNav');
 await page.waitForFunction(()=>window.document.getElementById('workspaceNav')||false,{},{timeout:10000}).catch(e=>{throw Error('No se inició el escritorio: '+errors.join(' | ')+'; '+e.message)});
 await nav.waitFor({state:'visible'});
 assert.equal(await nav.locator('button[data-view]').count(),18);
 assert.equal(await page.locator('[data-workspace]:visible').count(),1);
 assert.equal(await page.locator('[data-workspace="home"]').isVisible(),true);
 await page.screenshot({path:path.join(out,'escritorio-1366.png'),fullPage:true});
 const open=async key=>{await nav.locator('button[data-view="'+key+'"]').click();assert.equal(await page.locator('[data-workspace]:visible').count(),1);assert.equal(await page.locator('[data-workspace="'+key+'"]').isVisible(),true)};
 for(const key of ['library','module','programming','unit','identity','materials','prompts','editorial','practice','production','portfolio','exam','grade','review','api','security','help'])await open(key);
 // Switching modes is only a presentation and permission change.
 await open('api');
 assert.equal(await page.locator('#aiSend').isVisible(),false);
 assert.equal(await page.locator('#credentialRows').isVisible(),false);
 assert.equal(await page.locator('#manualPromptCopy').isVisible(),true);
 const projectBeforeMode=await page.evaluate(()=>JSON.stringify(state));
 await page.locator('#aiPrompt').fill('BORRADOR DE CAMBIO DE MODALIDAD');
 await page.locator('#workModeChange').click();
 assert.equal(await page.locator('#workModeDialog').isVisible(),true);
 await page.locator('#workModeApi').click();
 assert.equal(await page.locator('#workModeDialog').isVisible(),false);
 assert.equal(await page.locator('#aiSend').isVisible(),true);
 assert.equal(await page.locator('#credentialRows').isVisible(),true);
 assert.equal(await page.locator('#manualPromptCopy').isVisible(),false);
 assert.equal(await nav.locator('button[data-view="prompts"]').isVisible(),false);
 await page.locator('#navSearch').fill('prompts');await page.locator('#navSearch').fill('');
 assert.equal(await nav.locator('button[data-view="prompts"]').isVisible(),false);
 assert.equal(await page.locator('#aiPrompt').inputValue(),'BORRADOR DE CAMBIO DE MODALIDAD');
 await page.screenshot({path:path.join(out,'modo-api.png'),fullPage:true});
 await page.locator('#workModeChange').click();await page.locator('#workModeManual').click();
 assert.equal(await page.locator('#aiSend').isVisible(),false);
 assert.equal(await nav.locator('button[data-view="prompts"]').isVisible(),true);
 assert.equal(await page.locator('#aiPrompt').inputValue(),'BORRADOR DE CAMBIO DE MODALIDAD');
 assert.equal(await page.evaluate(()=>JSON.stringify(state)),projectBeforeMode);
 const denied=await page.evaluate(async()=>{try{await trackedApiGenerate({},'generation');return false;}catch(e){return String(e).includes('modo manual');}});
 assert.equal(denied,true);
 await page.locator('#aiPrompt').fill('');
 await page.screenshot({path:path.join(out,'modo-manual.png'),fullPage:true});
 checks.push('Modalidades manual/API: selector, controles adaptativos, bloqueo de envío y conservación de borradores y proyecto');

 await open('editorial');await page.locator('#edInput').fill('Borrador de auditoría');
 await open('portfolio');await open('editorial');assert.equal(await page.locator('#edInput').inputValue(),'Borrador de auditoría');
 await page.locator('#edInput').fill('');
 await open('home');await page.locator('#navSearch').fill('calificaciones');assert.equal(await nav.locator('button[data-view="grade"]').isVisible(),true);assert.equal(await nav.locator('button[data-view="editorial"]').isVisible(),false);await page.locator('#navSearch').fill('');
 await open('library');await page.locator('#projectSearch').fill('no-existe-123');assert.match(await page.locator('#projectCount').innerText(),/0 unidades/);await page.locator('#projectSearch').fill('');
 await page.locator('#newModule').click();assert.equal(await page.locator('[data-workspace="module"]').isVisible(),true);await page.locator('#module').fill('Proyecto de auditoría UI');
 await page.locator('#newUnit').click();assert.equal(await page.locator('[data-workspace="unit"]').isVisible(),true);await page.locator('#unit').fill('Unidad de auditoría UI');
 await open('library');await page.locator('#projectSearch').fill('Unidad de auditoría UI');assert.match(await page.locator('#projectCount').innerText(),/1 unidades/);
 for(const id of ['aiProvider','rvProvider','credentialProvider','apiLedgerProvider'])assert.equal(await page.locator('#'+id+' option[value="Anthropic"]').count(),1);
 assert.equal(await page.locator('#provider option[value="Claude"]').count(),1);
 for(const name of ['Qwen','Kimi'])for(const id of ['provider','aiProvider','rvProvider','credentialProvider','apiLedgerProvider'])assert.equal(await page.locator('#'+id+' option[value="'+name+'"]').count(),1);
 assert.equal(await page.locator('#autoProvider option').count(),0,'No mostrar perfiles de producción antes de consultar el almacén nativo');
 assert.equal(await page.locator('#autoKey').count(),0,'La producción automática solo usa perfiles protegidos');
 checks.push('Qwen y Kimi configurables; el selector automático excluye perfiles no disponibles');
 checks.push('Anthropic disponible en generación, revisión, automatización, credenciales, consumo y prompts');
 assert.equal(await page.locator('#compact').count(),0);assert.equal(await page.getByText('Abrir ChatGPT',{exact:false}).count(),0);assert.equal(await page.locator('#workspaceNav').isVisible(),true);
 await open('home');await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),true);await page.screenshot({path:path.join(out,'escritorio-390.png'),fullPage:true});
 await page.setViewportSize({width:1366,height:850});
 await open('security');assert.equal(await page.locator('#restoreDatabase').isDisabled(),true);
 await open('home');
 checks.push('Escritorio: 18 áreas, navegación, búsqueda, borradores, altas y retirada de accesos de cabecera; capturas 1366 y 390');


 // Audit in a separate page to avoid changing the existing pilot fixture.
 const catPage=await browser.newPage();
 try{
  await catPage.goto('http://127.0.0.1:'+server.address().port+'/');
  await catPage.waitForFunction(()=>window.FP360ADG?.cycles?.length===4);
  const catalog=await catPage.evaluate(()=>window.FP360ADG);
  assert.equal(catalog.cycles.reduce((n,c)=>n+c.modules.length,0),68);
  assert.deepEqual(catalog.cycles.map(c=>c.modules.length),[9,21,19,19]);
  for(const c of catalog.cycles)for(const m of c.modules){
   assert.ok(m.outcomes.length>0&&m.outcomes.every(r=>r.criteria.length>0));
  }
  await catPage.locator('#workspaceNav button[data-view="module"]').click();
  await catPage.locator('#adgCycle').selectOption('gm');
  await catPage.locator('#adgYear').selectOption('2.º');
  assert.equal(await catPage.locator('#adgModule option[value="0441"]').count(),0);
  await catPage.locator('#adgYear').selectOption('1.º');
  await catPage.locator('#adgModule').selectOption('0441');
  assert.match(await catPage.locator('#adgCatalogStatus').innerText(),/5 RA · 41 CE/);
  const accept=d=>d.accept();catPage.on('dialog',accept);
  await catPage.locator('#adgCreate').click();
  await catPage.locator('#unit').fill('Unidad ficticia de comprobación');
  await catPage.locator('#unit').dispatchEvent('change');
  await catPage.locator('[data-ce="RA4.a"]').check();
  await catPage.locator('[data-ce="RA4.e"]').check();
  await catPage.locator('#adgApplyCE').click();
  assert.equal(await catPage.evaluate(()=>U().curriculum.outcomes[0].id),'RA4');
  assert.equal(await catPage.evaluate(()=>U().curriculum.outcomes[0].criteria.length),2);
  assert.equal(await catPage.evaluate(()=>U().production.contextReview),'');
  await catPage.reload();
  await catPage.waitForFunction(()=>U().curriculum?.outcomes[0].criteria.length===2);
  await catPage.locator('#workspaceNav button[data-view="module"]').click();
  await catPage.getByText('Cobertura curricular del módulo activo',{exact:true}).click();
  assert.match(await catPage.locator('#adgCoverageSummary').innerText(),/2\/41 CE del catálogo asignados · 39 sin asignar/);
  await catPage.locator('#workspaceNav button[data-view="unit"]').click();
  await catPage.getByRole('button',{name:'Marcar CE sin asignar a ninguna unidad',exact:true}).click();
  assert.equal(await catPage.locator('#adgUnitRows input[data-ce]:checked').count(),41);
  assert.equal(await catPage.evaluate(()=>U().curriculum.outcomes[0].criteria.length),2,'Marcar no equivale a guardar');
  catPage.off('dialog',accept);
  await catPage.screenshot({path:path.join(out,'catalogo-adg.png'),fullPage:true});
  await catPage.locator('#workspaceNav button[data-view="module"]').click();
  const origin=await catPage.evaluate(()=>M().id);
  await catPage.locator('#editionYear').fill('2026/2027');
  await catPage.locator('#editionLabel').fill('Grupo A');
  await catPage.locator('#editionSave').click();
  await catPage.getByText('Crear otra edición a partir de este módulo',{exact:true}).click();
  await catPage.locator('#editionNewYear').fill('2027/2028');
  await catPage.locator('#editionNewLabel').fill('Grupo B');
  const acceptEdition=d=>d.accept();catPage.on('dialog',acceptEdition);
  try{
   await catPage.locator('#editionCreate').click();
   await catPage.waitForFunction(id=>M().id!==id,origin);
  }finally{catPage.off('dialog',acceptEdition);}
  assert.equal(await catPage.evaluate(()=>M().edition.academicYear),'2027/2028');
  assert.equal(await catPage.evaluate(()=>M().edition.parent),origin);
  assert.equal(await catPage.evaluate(()=>M().gradeBook.records.length),0);
  assert.equal(await catPage.evaluate(()=>U().curriculum.outcomes[0].criteria.length),2);
  assert.equal(await catPage.evaluate(id=>state.modules.find(m=>m.id===id).edition.academicYear,origin),'2026/2027');
  await catPage.locator('#workspaceNav button[data-view="library"]').click();
  await catPage.locator('#editionFilter').selectOption('2027/2028');
  assert.match(await catPage.locator('#projectCount').innerText(),/1 unidades/);
  assert.match(await catPage.locator('#projectResults').innerText(),/2027\/2028/);
  assert.ok(!(await catPage.locator('#projectResults').innerText()).includes('2026/2027'));
  await catPage.screenshot({path:path.join(out,'ediciones-academicas.png'),fullPage:true});
  await catPage.reload();await catPage.waitForFunction(()=>M().edition.academicYear==='2027/2028');
  checks.push('Ediciones académicas: clonación independiente, currículo conservado, filtro por año y persistencia');
  // A deliberately fictitious second family, never represented as official.
  await catPage.locator('#workspaceNav button[data-view="module"]').click();
  await catPage.getByText('Importar currículos y gestionar catálogos',{exact:true}).click();
  const custom={schema:'fp360.curriculum.family.v1',id:'fixture-other-family-v1',family:'Familia ficticia de auditoría',revision:'Ficticia 1',territory:'Canarias',regional:'Fuente ficticia',cycles:[{id:'fixture-cycle',title:'Ciclo ficticio',modules:[{code:'0001',title:'Módulo ficticio',source:'Fuente ficticia',year:'1.º',hoursAnnual:96,outcomes:[{id:'RA1',text:'RA ficticio',criteria:[{id:'RA1.a',text:'CE ficticio'}]}],contents:['Contenido ficticio']}]}]};
  await catPage.locator('#catalogueFile').setInputFiles({name:'familia-ficticia.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(custom))});
  await catPage.waitForFunction(()=>document.getElementById('catalogueInput').value.includes('fixture-other-family-v1'));
  const acceptCatalogue=d=>d.accept();catPage.on('dialog',acceptCatalogue);
  try{
   await catPage.locator('#catalogueImport').click();
   await catPage.waitForFunction(()=>document.getElementById('adgFamily').value==='fixture-other-family-v1');
   await catPage.reload();
   await catPage.locator('#workspaceNav button[data-view="module"]').click();
   assert.equal(await catPage.locator('#adgFamily').inputValue(),custom.id);
   await catPage.locator('#adgCycle').selectOption('fixture-cycle');
   await catPage.locator('#adgModule').selectOption('0001');
   await catPage.locator('#adgCreate').click();
   await catPage.locator('#unit').fill('Unidad ficticia importada');await catPage.locator('#unit').dispatchEvent('change');
   await catPage.locator('[data-ce="RA1.a"]').check();
   await catPage.locator('#adgApplyCE').click();
   assert.equal(await catPage.evaluate(()=>M().catalogue.catalogId),custom.id);
   assert.equal(await catPage.evaluate(()=>U().curriculum.outcomes[0].criteria[0].text),'CE ficticio');
   assert.match(await catPage.evaluate(()=>M().sources),/importación docente/);
   await catPage.reload();
   await catPage.waitForFunction(()=>M().catalogue?.catalogId==='fixture-other-family-v1');
   assert.equal(await catPage.evaluate(()=>M().catalogue.record.outcomes[0].criteria[0].text),'CE ficticio');
   await catPage.locator('#workspaceNav button[data-view="module"]').click();
   assert.equal(await catPage.locator('#adgFamily').inputValue(),custom.id);
   assert.equal(await catPage.locator('#adgFamily option[value="adg"]').count(),1);
   await catPage.screenshot({path:path.join(out,'catalogos-profesionales.png'),fullPage:true});
  }finally{catPage.off('dialog',acceptCatalogue);}
  checks.push('Importación de otra familia, predeterminado persistente, selección CE y copia curricular en proyecto');


  checks.push('Catálogo ADG: cuatro ciclos, 68 entradas, selección literal 0441, filtro de curso, cobertura y persistencia sin aprobación');
 }finally{await catPage.close();}
 // Separate synthetic project: create plan without a roster, add students,
 // grade original evidence and render the private automatic draft ZIP.
 const gradePage=await browser.newPage({acceptDownloads:true});
 try{
  await gradePage.goto('http://127.0.0.1:'+server.address().port+'/');
  await gradePage.waitForFunction(()=>document.getElementById('workspaceNav'));
  const fixture=pilot();
  await gradePage.evaluate(({m,u,portfolio})=>{
   u.curriculum={module:m.module,source:m.sources,outcomes:portfolio.outcomes};
   Object.assign(u,FP360VISUAL.curriculumText(u.curriculum),{selected:['portfolio','test','grade'],activityCount:4,questionCount:8});
   m.gradeBook={plan:null,records:[]};state=normalize({version:1,modules:[m],mid:m.id,uid:u.id});fill();showWorkspace('grade');
  },fixture);
  assert.equal(await gradePage.locator('#autoOpen').isDisabled(),true);
  await gradePage.getByText('Crear plan de evaluación desde las unidades',{exact:true}).click();
  await gradePage.locator('#rosterPlan').click();
  assert.equal(JSON.parse(await gradePage.locator('#gbPlan').inputValue()).students.length,0);
  const accept=d=>d.accept();gradePage.on('dialog',accept);
  await gradePage.locator('#gbSave').click();
  await gradePage.locator('#rosterInput').fill('codigo;grupo;nombre\nFICTICIO_A;Grupo piloto;NOMBRE_FICTICIO_RESERVADO\nFICTICIO_B;Grupo piloto');
  await gradePage.locator('#rosterAdd').click();
  assert.match(await gradePage.locator('#rosterStatus').innerText(),/2 alumnos/);
  const evidence=await gradePage.evaluate(()=>{
   const r=U().examDocs[0],a=FP360EXAM.assignExam(r.doc,r.id,'FICTICIO_A',1);
   return {schema:'fp360.portfolio.evidence.v1',version:a.version,student:'FICTICIO_A',finished:true,answers:a.questions.map(q=>({id:q.id,value:q.correct})),updated:'2026-01-01T10:00:00Z'};
  });
  await gradePage.locator('#directKind').selectOption('exam');
  await gradePage.locator('#directBank').selectOption('bank1');
  await gradePage.locator('#directFiles').setInputFiles({name:'entrega-ficticia.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(evidence))});
  await gradePage.locator('#directGradeRun').click();
  await gradePage.waitForFunction(()=>document.getElementById('directGradeLog').textContent.includes('1 entregas incorporadas'));
  assert.equal(await gradePage.evaluate(()=>M().gradeBook.records[0].verification),'recalculated');
  const bytes=await gradePage.evaluate(async()=>{
   const before=JSON.stringify(U().production),m=M(),V=FP360PRODUCTION;
   const result=await V.runAutomaticProduction(m,validateEditorial,{batchSize:2,minimum:1,quota:2,attempts:2,minutes:20,penalty:.25,passPercent:50,noRepeat:true},{id:()=>{throw Error('No debe generar')},now:()=>'',persist:async()=>{throw Error('No debe escribir')},request:async()=>{throw Error('No debe llamar a API')}});
   if(result.generated!==0||result.reused!==3)throw Error('Reutilización incorrecta');
   const img=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;c.getContext('2d').fillRect(0,0,w,h);return {data:c.toDataURL('image/jpeg',.9),width:w,height:h};};
   const images={roles:{header:img(960,100),footer:img(960,70)},byName:{}};
   const pack=await V.buildAutomaticDraftZip(m,validateEditorial,(x,t,aud)=>V.renderProductionTask(t,aud,m,images,window,{draft:true}));
   if(JSON.stringify(U().production)!==before)throw Error('La producción automática no debe aprobar');
   return Array.from(new Uint8Array(pack.bytes));
  });
  const draftZip=await JSZip.loadAsync(Buffer.from(bytes)),audit=JSON.parse(await draftZip.file('AUDITORIA.json').async('string'));assert.equal(audit.reviewed,false);
  for(const entry of audit.packages){
   const nested=await JSZip.loadAsync(await draftZip.file(entry.name).async('nodebuffer'));
   const manifest=JSON.parse(await nested.file('MANIFIESTO.json').async('string'));
   const unitZip=await JSZip.loadAsync(await nested.file(manifest.units[0].file).async('nodebuffer'));
   if(entry.audience==='alumnado'){
    const html=await unitZip.file('portfolio/portafolio.html').async('string');
    assert.ok(!html.includes('SOLUCION_RESERVADA_PILOTO'));assert.ok(!html.includes('NOMBRE_FICTICIO_RESERVADO'));
    assert.ok(!unitZip.file('portfolio/maestro_RESERVADO.json'));
   }else{
    const rules=await unitZip.file('grade/reglas_RESERVADO.json').async('string');
    assert.ok(!rules.includes('NOMBRE_FICTICIO_RESERVADO'));assert.ok(!rules.includes('FICTICIO_A'));
   }
  }
  await gradePage.reload();await gradePage.waitForFunction(()=>M().gradeBook.plan?.students.length===2&&M().gradeBook.records.length===1);
  await gradePage.locator('#workspaceNav button[data-view="grade"]').click();
  await gradePage.screenshot({path:path.join(out,'alumnado-calificacion.png'),fullPage:true});
  gradePage.off('dialog',accept);
  checks.push('Producción automática sin regenerar maestros, ZIP real reservado, plan sin alumnos, alta CSV y calificación original persistida');
 }finally{await gradePage.close();}
 const sample=pilot();
 await open('portfolio');
 const pf=structuredClone(sample.portfolio);pf.module='Proyecto de auditoría UI';pf.unit='Unidad de auditoría UI';
 await page.locator('#pfInput').fill(JSON.stringify(pf));
 await page.locator('#visual-pfInput summary').click();await page.locator('#visual-load-pfInput').click();
 await page.locator('#visual-body-pfInput').getByLabel('Respuesta numérica',{exact:true}).fill('85');
 await page.locator('#visual-body-pfInput').getByRole('button',{name:'Aplicar elemento al borrador',exact:true}).click();
 assert.equal(JSON.parse(await page.locator('#pfInput').inputValue()).activities[0].answer,85);
 await page.locator('#pfSave').click();assert.match(await page.locator('#pfStatus').innerText(),/Versión incorporada/);
 await open('exam');
 const bank=structuredClone(sample.bank);bank.module=pf.module;bank.unit=pf.unit;
 await page.locator('#exInput').fill(JSON.stringify(bank));await page.locator('#visual-exInput summary').click();await page.locator('#visual-load-exInput').click();
 await page.locator('#visual-body-exInput').getByLabel('Intentos',{exact:true}).fill('1');
 await page.locator('#visual-body-exInput').getByRole('button',{name:'Aplicar política y cuotas al borrador',exact:true}).click();
 assert.equal(JSON.parse(await page.locator('#exInput').inputValue()).policy.attempts,1);
 await page.locator('#visual-body-exInput').getByLabel('Enunciado',{exact:true}).fill('Pregunta modificada en el editor visual');
 await page.locator('#visual-body-exInput').getByRole('button',{name:'Aplicar elemento al borrador',exact:true}).click();
 assert.equal(JSON.parse(await page.locator('#exInput').inputValue()).questions[0].prompt,'Pregunta modificada en el editor visual');
 await page.locator('#exSave').click();assert.match(await page.locator('#exStatus').innerText(),/Banco guardado/);
 await open('grade');
 const plan=structuredClone(sample.plan);plan.module=pf.module;for(const r of plan.outcomes)for(const c of r.criteria)for(const slot of c.slots)slot.unit=pf.unit;
 await page.locator('#gbPlan').fill(JSON.stringify(plan));await page.locator('#visual-gbPlan summary').click();await page.locator('#visual-load-gbPlan').click();
 await page.locator('#visual-body-gbPlan').getByLabel('CE superados exigidos (%)',{exact:true}).fill('70');
 await page.locator('#visual-body-gbPlan').getByRole('button',{name:'Aplicar reglas al borrador',exact:true}).click();
 assert.equal(JSON.parse(await page.locator('#gbPlan').inputValue()).rules.requiredCEPercent,70);
 await page.screenshot({path:path.join(out,'editor-ponderaciones.png'),fullPage:true});
 await open('home');checks.push('Editores visuales: modificación de actividad, banco, reglas y guardado de nuevas versiones');

 await open('module');await page.locator('#sources').fill('Fuente ficticia de auditoría');
 await open('unit');await page.locator('#curriculumForm summary').click();
 await page.locator('#curriculumRows').getByLabel('Código RA',{exact:true}).fill('RA1');
 await page.locator('#curriculumRows').getByLabel('RA: texto literal',{exact:true}).fill('Resultado de auditoría');
 await page.locator('#curriculumRows').getByLabel('Código CE',{exact:true}).fill('CE1');
 await page.locator('#curriculumRows').getByLabel('CE: texto literal',{exact:true}).fill('Criterio de auditoría');
 page.once('dialog',d=>d.accept());await page.locator('#curriculumSave').click();
 assert.match(await page.locator('#curriculumStatus').innerText(),/Ficha guardada/);
 await open('portfolio');await page.locator('#start-pfInput summary').click();await page.locator('#startPfTitle').fill('Desde cero');await page.locator('#startPfInstructions').fill('Resuelve la actividad');
 page.once('dialog',d=>d.accept());await page.locator('#start-go-pfInput').click();
 const form=page.locator('#visual-body-pfInput');await form.getByLabel('Tipo',{exact:true}).selectOption('number');
 await form.getByLabel('Enunciado',{exact:true}).fill('Calcula 2+2');
 await form.getByLabel('Respuesta numérica',{exact:true}).fill('4');
 await form.getByRole('button',{name:'Aplicar elemento al borrador',exact:true}).click();
 assert.equal(JSON.parse(await page.locator('#pfInput').inputValue()).activities[0].answer,4);
 await page.locator('#pfSave').click();assert.match(await page.locator('#pfStatus').innerText(),/Versión incorporada/);
 checks.push('Ficha curricular confirmada y creación del primer portafolio desde formulario');

 await open('unit');await page.locator('#contents').fill('Contenidos de auditoría');await page.locator('#scenario').fill('Supuesto ficticio común');
 await open('identity');await page.locator('#identity').selectOption('create');
 await open('materials');await page.locator('#res-portfolio').check();
 await open('api');await page.locator('#guidedGeneration summary').click();await page.locator('#genTask').selectOption('portfolio');await page.locator('#genCount').fill('1');await page.locator('#genMinimum').fill('1');await page.locator('#genPrepare').click();
 assert.match(await page.locator('#genStatus').innerText(),/Petición preparada/);
 const guided=await page.evaluate(()=>U().portfolioDocs.at(-1).doc);
 const incorrect=structuredClone(guided);incorrect.outcomes[0].criteria[0].text='Texto modificado';
 await page.locator('#genManual').fill(JSON.stringify(incorrect));await page.locator('#genTransfer').click();
 assert.match(await page.locator('#genStatus').innerText(),/CE literales/);
 await page.locator('#genManual').fill(JSON.stringify(guided));await page.locator('#genTransfer').click();
 assert.equal(await page.locator('[data-workspace="portfolio"]').isVisible(),true);assert.equal(JSON.parse(await page.locator('#pfInput').inputValue()).activities[0].answer,4);
 await page.locator('#pfInput').fill('');
 checks.push('Generador guiado manual: contexto confirmado, rechazo de CE alterado y traslado válido');

 await open('api');
 await page.locator('#genTask').selectOption('portfolio');await page.locator('#genCount').fill('2');
 await page.locator('#batchPanel summary').click();await page.locator('#batchTitle').fill('Portafolio por lotes');await page.locator('#batchSize').fill('1');await page.locator('#batchInstructions').fill('Resuelve.');
 await page.locator('#batchStart').click();
 for(let i=0;i<2;i++){
  page.once('dialog',d=>d.accept());await page.locator('#batchNext').click();
  const response=await page.evaluate(()=>{const b=U().batch,r=window.FP360VISUAL.batchRequest(b,M(),U());return {schema:'fp360.batch.response.v1',request:r.id,items:r.slots.map(a=>({...a,kind:'number',difficulty:'basic',prompt:'Ejercicio de auditoría '+a.id,points:1,answer:4,tolerance:0,unit:''}))}});
  await page.locator('#batchResponse').fill(JSON.stringify(response));page.once('dialog',d=>d.accept());await page.locator('#batchAccept').click();
  assert.match(await page.locator('#batchProgress').innerText(),new RegExp((i+1)+'/2'));
 }
 await page.locator('#batchFinish').click();
 assert.equal(await page.locator('[data-workspace="portfolio"]').isVisible(),true);assert.equal(JSON.parse(await page.locator('#pfInput').inputValue()).activities.length,2);
 await page.locator('#pfSave').click();
 checks.push('Generación por lotes en interfaz: 2 lotes, validación, maestro completo y guardado');

 // Isolated UI fixture: no actual originals or institutional approval.
 await page.evaluate(()=>{const m=M(),u=U();u.selected=['portfolio'];m.approved=true;m.identity='existing';m.assetInventory='Original sintético de auditoría';u.production={choices:{},reviews:{},contextReview:''};});
 await open('production');await page.waitForFunction(()=>document.getElementById('prodNextLabel').textContent.includes('contexto de producción'));
 page.once('dialog',d=>d.accept());await page.locator('#prodNext').click();
 await page.waitForFunction(()=>document.getElementById('prodNextLabel').textContent.includes('versión compatible'));
 const select=page.locator('[data-production-task="portfolio"] select');
 const candidates=await select.locator('option').allTextContents();assert.ok(candidates.some(x=>x.includes('compatible')));
 const value=await select.locator('option').evaluateAll(o=>o.filter(x=>x.textContent.includes(' · compatible')).at(-1).value);await select.selectOption(value);
 await page.waitForFunction(()=>document.getElementById('prodNextLabel').textContent.includes('Revisa la versión'));
 await page.locator('#prodNext').click();assert.equal(await page.locator('[data-workspace="portfolio"]').isVisible(),true);assert.equal(await page.locator('#pfHistory').inputValue(),value);
 await open('production');await page.waitForFunction(()=>document.getElementById('prodNextLabel').textContent.includes('Revisa la versión'));
 page.once('dialog',d=>d.accept());await page.locator('[data-production-task="portfolio"]').getByRole('button',{name:'Confirmar revisión de contenido',exact:true}).click();
 await page.waitForFunction(()=>document.getElementById('prodNextLabel').textContent.includes('Unidad revisada'));
 assert.equal(await page.locator('#prodNext').isDisabled(),true);
 checks.push('Itinerario secuencial: selección de maestro existente, revisión explícita y fin sin regeneración');

 await page.locator('#coherencePanel summary').click();
 await page.locator('#coherenceRules').fill('portfolio | prohíbe | Fuga de solución | Ejercicio de auditoría');
 await page.locator('#coherenceSave').click();
 await page.waitForFunction(()=>document.getElementById('coherenceStatus').textContent.includes('1 errores'));
 assert.equal(await page.locator('#prodStudent').isDisabled(),true);
 assert.match(await page.locator('#coherenceResults').innerText(),/literal prohibido/);
 await page.locator('#coherenceRules').fill('portfolio | contiene | Enunciado | Ejercicio de auditoría');
 await page.locator('#coherenceSave').click();
 await page.waitForFunction(()=>document.getElementById('coherenceStatus').textContent.includes('0 errores'));
 checks.push('Auditoría de coherencia: regla prohibida detectada y bloqueo de distribución, corrección literal');

 // Module-level dashboard must derive status from all units without changing any record.
 const controlModule=await page.evaluate(()=>({id:M().id,active:U().id,units:M().units.map(u=>u.id),before:JSON.stringify(M())}));
 await page.locator('#moduleControlRefresh').click();
 await page.waitForFunction(()=>!document.getElementById('moduleControlExport').disabled);
 const moduleRows=page.locator('#moduleControlRows [data-module-control-unit]');
 assert.equal(await moduleRows.count(),controlModule.units.length);
 assert.equal(await page.evaluate(()=>JSON.stringify(M())),controlModule.before,'El control modificó la biblioteca');
 assert.match(await page.locator('#moduleControlStatus').innerText(),/unidades listas/);
 const activeRow=page.locator('[data-module-control-unit="'+controlModule.active+'"]');
 assert.ok(await activeRow.getByText('Ver tareas e incidencias').count());
 const alternative=controlModule.units.find(id=>id!==controlModule.active);
 if(alternative){
  await page.locator('[data-module-control-unit="'+alternative+'"]').getByRole('button',{name:'Abrir producción de esta unidad'}).click();
  assert.equal(await page.evaluate(()=>U().id),alternative);
  await page.waitForFunction(()=>!document.getElementById('moduleControlExport').disabled);
  await activeRow.getByRole('button',{name:'Abrir producción de esta unidad'}).click();
  assert.equal(await page.evaluate(()=>U().id),controlModule.active);
  await page.waitForFunction(()=>!document.getElementById('moduleControlExport').disabled);
 }
 const moduleDownload=page.waitForEvent('download');await page.locator('#moduleControlExport').click();
 const moduleFile=await moduleDownload;
 const moduleReport=JSON.parse(await fs.readFile(await moduleFile.path(),'utf8'));
 assert.equal(moduleReport.schema,'fp360.module.control.v1');
 assert.equal(moduleReport.units.length,controlModule.units.length);
 assert.ok(!JSON.stringify(moduleReport).includes('"gradeBook"'));
 assert.equal(await page.locator('#moduleStudent').isDisabled(),true);
 assert.equal(await page.locator('#moduleTeacher').isDisabled(),true);
 await page.screenshot({path:path.join(out,'control-modulo.png'),fullPage:true});
 checks.push('Control del módulo: todas las unidades, navegación, informe reservado e inmutabilidad');
 await page.locator('#workModeChange').click();await page.locator('#workModeApi').click();
 await page.getByText('Plan de producción y previsión de peticiones',{exact:true}).click();
 await page.locator('#modulePlanBatch').fill('10');
 await page.locator('#modulePlanBatch').dispatchEvent('change');
 await page.waitForFunction(()=>!document.getElementById('modulePlanExport').disabled);
 assert.equal(await page.locator('#modulePlanRows [data-plan-unit]').count(),controlModule.units.length);
 assert.match(await page.locator('#modulePlanSummary').innerText(),/Peticiones iniciales estimadas/);
 const plannedDownload=page.waitForEvent('download');await page.locator('#modulePlanExport').click();
 const plannedFile=await plannedDownload;
 const plannedReport=JSON.parse(await fs.readFile(await plannedFile.path(),'utf8'));
 assert.equal(plannedReport.schema,'fp360.module.plan.v1');assert.equal(plannedReport.batchSize,10);
 assert.equal(plannedReport.units.length,controlModule.units.length);
 checks.push('Plan de producción: previsión editable y exportación reservada');
 await page.locator('#workModeChange').click();await page.locator('#workModeManual').click();

 const expectedStep=await page.evaluate(async()=>window.FP360PRODUCTION.nextModuleAction(M(),await window.FP360PRODUCTION.inspectModuleProduction(M(),validateEditorial)));
 if(['context','selection','identity'].includes(expectedStep.kind)){
  await page.waitForFunction(()=>!document.getElementById('moduleNext').disabled);
  assert.match(await page.locator('#moduleNextLabel').innerText(),/ · /);
  const old=await page.evaluate(()=>JSON.stringify(M().units.map(u=>u.production)));
  const accept=d=>d.accept();page.on('dialog',accept);
  try{
   await page.locator('#moduleNext').click();
   await page.waitForFunction(id=>U().id===id,expectedStep.unitId);
   await page.waitForFunction(()=>activeWorkspace!=='production');
  }finally{page.off('dialog',accept);}
  assert.equal(await page.evaluate(()=>JSON.stringify(M().units.map(u=>u.production))),old);
  assert.ok(['unit','module','materials','identity'].includes(await page.evaluate(()=>activeWorkspace)));
  checks.push('Asistente del módulo: abre primera unidad pendiente sin modificar revisiones');
 }








 const r=await page.evaluate(async({m,u,portfolio,bank,plan})=>{
  const A=(ok,msg)=>{if(!ok)throw Error(msg)};
  const P=window.FP360PRODUCTION,PF=window.FP360PORTFOLIO,E=window.FP360EXAM,G=window.FP360GRADE;
  const img=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d');x.fillStyle='#103b62';x.fillRect(0,0,w,h);x.fillStyle='#008b98';x.fillRect(0,h*.75,w,h*.25);return {data:c.toDataURL('image/jpeg',.9),width:w,height:h}};
  const images={roles:{cover:img(595,842),wide:img(960,540),header:img(960,100),footer:img(960,70)},byName:{}};
  const config={margin:20,vertical:25,cell:3,cellV:2.5,boxPad:4,font:11};
  let report=await P.inspectProduction(m,u,validateEditorial);
  u.production.contextReview=report.base;
  for(const t of report.tasks){report=await P.inspectProduction(m,u,validateEditorial);const a=report.tasks.find(x=>x.id===t.id);A(a.ready,a.id+': '+a.error);u.production.reviews[a.id]=a.stamp}
  report=await P.inspectProduction(m,u,validateEditorial);A(report.complete,'Producción incompleta');
  // Real browser rendering for two independently approved portfolio units.
 const whole=structuredClone(m);
 whole.units=[0,1].map(i=>{
  const v=structuredClone(u);v.id='whole-'+i;v.unit='Unidad sintética '+i;v.selected=['portfolio'];
  v.portfolioDocs.forEach(r=>r.doc.unit=v.unit);v.production={choices:{portfolio:'portfolio1'},reviews:{},contextReview:''};
  return v;
 });
 for(const v of whole.units){
  let z=await P.inspectProduction(whole,v,validateEditorial);v.production.contextReview=z.base;
  z=await P.inspectProduction(whole,v,validateEditorial);A(z.tasks.length===1&&z.tasks[0].ready,'Unidad de módulo no preparada');
  v.production.reviews.portfolio=z.tasks[0].stamp;
 }
 const wholeReports=await P.inspectModuleProduction(whole,validateEditorial),moduleOutputs={};
 for(const audience of ['alumnado','profesorado']){
  const z=await P.buildModuleZip(wholeReports,audience,(x,t,a)=>P.renderProductionTask(t,a,config,images,window));
  moduleOutputs[audience]=Array.from(new Uint8Array(z.bytes));
 }
 const outputs={};for(const audience of ['alumnado','profesorado']){
   const z=await P.buildProductionZip(report,audience,(t,a)=>P.renderProductionTask(t,a,config,images,window));
   outputs[audience]={bytes:Array.from(new Uint8Array(z.bytes)),entries:z.entries};
  }
  let book={plan,records:[]};const grades=[];
  for(let i=0;i<5;i++){
   const student=plan.students[i].code,version='portfolio1',evidence={schema:'fp360.portfolio.evidence.v1',version,student,finished:true,answers:[
    {id:'p1',value:i===3?'0':'84'},{id:'p2',value:i===3?'0':'1284'},{id:'p3',value:i===3?0:1},{id:'p4',value:'Respuesta ficticia'}
   ],updated:'2026-03-26T12:00:00Z'};
   const p=PF.assess(portfolio,version,evidence,{p4:{points:i===3?0:i===2?3:5,comment:'Valoración ficticia'}});
   book=G.appendRecord(book,G.recordFromEvidence(p,m,evidence,'p'+i,evidence.updated));
   if(i!==4){
    const a=E.assignExam(bank,'bank1',student,1,''),delivery={...evidence,version:a.version,answers:a.questions.map(q=>({id:q.id,value:(i===3||(i===2&&q.ce==='PILOTO-CE2'))?(q.correct+1)%q.options.length:q.correct}))};
    const er=E.gradeExam(bank,'bank1',student,1,'',delivery);
    book=G.appendRecord(book,G.recordFromEvidence(er,m,delivery,'e'+i,evidence.updated));
    if(i===2){
     const before=G.evaluate(book,student);A(before.passed===false&&before.passedCE===1,'La recuperación debe partir de un CE no superado.');
     const b=E.assignExam(bank,'bank1',student,2,'PILOTO-CE2'),recovery={...evidence,version:b.version,answers:b.questions.map(q=>({id:q.id,value:q.correct}))};
     const er2=E.gradeExam(bank,'bank1',student,2,'PILOTO-CE2',recovery);book=G.appendRecord(book,G.recordFromEvidence(er2,m,recovery,'r'+i,evidence.updated));
    }
   }
   const g=G.evaluate(book,student);grades.push({student,percent:g.percent,passed:g.passed,pending:g.pending});
  }
  A(grades[0].percent===100&&grades[1].percent===100&&grades[2].percent===94&&grades[3].percent===0&&grades[4].percent===null,'Resultados inesperados '+JSON.stringify(grades));
  A(grades[3].passed===false&&grades[4].passed===null,'Estados incorrectos');
  A(book.records.every(r=>r.verification==='recalculated'),'Registro no contrastado');return {outputs,moduleOutputs,grades,csv:G.exportCsv(book),tasks:report.tasks.map(t=>t.id)};
 },pilot());
 checks.push('13 tareas con dependencias y revisión simulada','Producción con motores reales y originales JPEG sintéticos','Cinco alumnos: corrección, importación, recuperación y calificación');
 for(const [audience,o] of Object.entries(r.outputs)){
  const bytes=Buffer.from(o.bytes);await fs.writeFile(path.join(out,audience+'.zip'),bytes);const z=await JSZip.loadAsync(bytes);
  const manifest=JSON.parse(await z.file('MANIFIESTO.json').async('string'));assert.equal(manifest.audience,audience);assert.equal(manifest.entries.length,o.entries.length);
  for(const f of manifest.entries){const content=await z.file(f.file).async('nodebuffer');assert.equal(content.length,f.bytes);
   if(f.file.endsWith('.pdf'))assert.equal(content.subarray(0,5).toString(),'%PDF-');
   if(f.file.endsWith('.docx'))assert.ok((await JSZip.loadAsync(content)).file('word/document.xml'));
   if(f.file.endsWith('.pptx'))assert.ok((await JSZip.loadAsync(content)).file('ppt/presentation.xml'));
  }
  if(audience==='alumnado'){
   assert.ok(!Object.keys(z.files).some(n=>/RESERVADO|solucionario|banco/i.test(n)));
   const pf=await z.file('portfolio/portafolio.html').async('string');assert.ok(!pf.includes('SOLUCION_RESERVADA_PILOTO'));assert.ok(!pf.includes('1.284 euros'));assert.ok(!pf.includes('84 euros'));assert.ok(!pf.includes('"correct":'));
   const inf=await JSZip.loadAsync(await z.file('infographic/infografias.zip').async('nodebuffer'));
   const png=await inf.file('PNG/infografia_001.png').async('nodebuffer');assert.equal(png.readUInt32BE(16),1920);assert.equal(png.readUInt32BE(20),1080);
   assert.ok(inf.file('SVG/infografia_001.svg'));assert.ok(inf.file('Coleccion_REVISION.pdf'));
   const scorm=await JSZip.loadAsync(await z.file('scorm/SCORM.zip').async('nodebuffer'));assert.match(await scorm.file('imsmanifest.xml').async('string'),/1\.2/);
   const p=await browser.newPage({acceptDownloads:true});p.on('pageerror',e=>errors.push(e.message));
   await p.goto('http://127.0.0.1:'+server.address().port+'/blank.html');
   await p.setContent(pf);await p.locator('#student').fill('PILOTO_NAVEGADOR');await p.locator('#start').click();
   await p.locator('#activities input').nth(0).fill('84');await p.locator('#activities input').nth(1).fill('1284');
   await p.locator('#activities input[type=radio]').nth(1).check();await p.locator('#activities textarea').fill('Respuesta ficticia');
   assert.equal(await p.locator('#finish').isDisabled(),true);
   for(const button of await p.getByRole('button',{name:'Confirmar respuesta definitiva',exact:true}).all()){ /* Locator indices change after confirmation; use the first remaining. */ p.once('dialog',d=>d.accept());await p.getByRole('button',{name:'Confirmar respuesta definitiva',exact:true}).first().click(); }
   assert.equal(await p.locator('#activities input').nth(0).isDisabled(),true);
   const download=async()=>{const promise=p.waitForEvent('download');await p.locator('#download').click();return (await promise).path()};
   const copy=await download();await p.locator('#verifyFile').setInputFiles(await copy);await p.waitForFunction(()=>!document.getElementById('finish').disabled);
   p.once('dialog',d=>d.accept());await p.locator('#finish').click();assert.equal(await p.locator('#exit').isDisabled(),true);
   const final=await download();await p.locator('#verifyFile').setInputFiles(await final);await p.waitForFunction(()=>!document.getElementById('exit').disabled);
   const ev=JSON.parse(await fs.readFile(await final,'utf8'));assert.equal(ev.finished,true);assert.equal(ev.answers[0].value,'84');
   await p.locator('#exit').click();await p.close();
   checks.push('PNG real 1920 × 1080, SVG, PDF recopilatorio y manifiesto SCORM','Portafolio en navegador: descarga real, verificación, finalización y salida');
  }else{
   assert.ok(z.file('exam/banco_RESERVADO.json'));assert.ok(z.file('portfolio/maestro_RESERVADO.json'));
   const rules=await z.file('grade/reglas_RESERVADO.json').async('string');assert.ok(!rules.includes('FICTICIO_'));assert.ok(!rules.includes('"students"'));
  }
 }
 for(const [audience,bytes] of Object.entries(r.moduleOutputs)){
  const z=await JSZip.loadAsync(Buffer.from(bytes)),manifest=JSON.parse(await z.file('MANIFIESTO.json').async('string'));
  assert.equal(manifest.audience,audience);assert.equal(manifest.units.length,2);
  for(const entry of manifest.units){
   const inner=await JSZip.loadAsync(await z.file(entry.file).async('nodebuffer'));
   if(audience==='alumnado'){
    assert.ok(inner.file('portfolio/portafolio.html'));assert.ok(!inner.file('portfolio/maestro_RESERVADO.json'));
    assert.ok(!(await inner.file('portfolio/portafolio.html').async('string')).includes('SOLUCION_RESERVADA_PILOTO'));
   }else{assert.ok(inner.file('portfolio/maestro_RESERVADO.json'));assert.ok(!inner.file('portfolio/portafolio.html'));}
  }
 }
 checks.push('ZIP de módulo con dos unidades, renderizado real de portafolios y separación de maestros');
 assert.deepEqual(errors,[]);
 await fs.writeFile(path.join(out,'calificaciones-ficticias.csv'),r.csv);
 await fs.writeFile(path.join(out,'resultado.json'),JSON.stringify({status:'PASS',checks,grades:r.grades,tasks:r.tasks,limitations:['Currículo sintético, no validación oficial','Chromium, no WebView2 instalado','Sin revisión visual de PDF/Office ni piloto Moodle','Sin llamadas API reales']},null,2));
 console.log(JSON.stringify({checks,grades:r.grades},null,2));
}catch(e){
 await fs.writeFile(path.join(out,'resultado.json'),JSON.stringify({status:'FAIL',checks,error:String(e),errors},null,2));throw e;
}finally{await browser.close();await new Promise(ok=>server.close(ok))}
