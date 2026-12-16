// Local, read-only audit of a complete FP360 library, using the same validators
// as the application. No API calls, approvals, exports or changes to the input.
// Usage: npm run build:editorial; npx playwright install chromium;
//        node audit/library-preflight.mjs path/to/library.json
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';

const input=process.argv[2];
if(!input||process.argv.length!==3){
 console.error('Uso: node audit/library-preflight.mjs biblioteca.json');
 process.exit(64);
}
const root=fileURLToPath(new URL('../frontend/',import.meta.url));
const raw=await fs.readFile(input);
if(raw.length>28*1024*1024)throw Error('Biblioteca superior a 28 MiB');
const library=JSON.parse(raw.toString('utf8').replace(/^\uFEFF/,''));
if(library.version!==1||!Array.isArray(library.modules)||!library.modules.length)
 throw Error('Biblioteca FP360 v1 no válida o vacía');
const server=http.createServer(async(req,res)=>{
 try{
  const pathname=new URL(req.url,'http://127.0.0.1').pathname;
  const name=pathname==='/'?'index.html':pathname.slice(1);
  if(!/^[a-zA-Z0-9_-]+\.(html|js)$/.test(name))throw Error('Ruta inválida');
  const bytes=await fs.readFile(path.join(root,name));
  res.writeHead(200,{'Content-Type':name.endsWith('.js')?'application/javascript':'text/html; charset=utf-8'});
  res.end(bytes);
 }catch{res.writeHead(404);res.end('Not found')}
});
let browser;
try{
 await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok)});
 browser=await chromium.launch({headless:true});
 const page=await browser.newPage();
 const origin='http://127.0.0.1:'+server.address().port;
 // Prevent any request to a remote host during the audit.
 await page.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
 const pageErrors=[];
 page.on('pageerror',e=>pageErrors.push(e.message));
 await page.goto(origin+'/');
 await page.waitForFunction(()=>typeof validateEditorial==='function'&&window.FP360PRODUCTION&&window.FP360GRADE);
 const result=await page.evaluate(async lib=>{
  const P=window.FP360PRODUCTION,G=window.FP360GRADE;
  const modules=[];let errors=0,blocked=0,warnings=0;
  for(const m of lib.modules){
   const item={id:m.id,module:m.module,units:[],plan:null};
   try{
    G.validatePlanForModule(m.gradeBook?.plan,m);
    item.plan={valid:true,criteria:m.gradeBook.plan.outcomes.reduce((s,r)=>s+r.criteria.length,0)};
   }catch(e){item.plan={valid:false,error:String(e.message||e)};errors++}
   if(!Array.isArray(m.units)||!m.units.length){item.error='Sin unidades';errors++}
   for(const u of Array.isArray(m.units)?m.units:[]){
    const entry={id:u.id,unit:u.unit,hours:u.hours};
    try{
     const report=await P.inspectProduction(m,u,validateEditorial);
     entry.contextReady=report.contextReady;
     entry.contextApproved=report.contextApproved;
     entry.identityReady=report.identityReady;
     entry.complete=report.complete;
     entry.audit=report.audit;
     entry.tasks=report.tasks.map(t=>({id:t.id,status:t.status,version:t.record?.id??null,error:t.error,compatible:t.compatible.length}));
     entry.counts={editorial:u.editorialDocs?.length??0,practice:u.practiceDocs?.length??0,portfolio:u.portfolioDocs?.length??0,exam:u.examDocs?.length??0,activities:u.portfolioDocs?.find(r=>r.id===u.production?.choices?.portfolio)?.doc.activities.length??0,questions:u.examDocs?.find(r=>r.id===u.production?.choices?.exam)?.doc.questions.length??0};
     entry.next=P.nextProductionAction(report).label;
     errors+=entry.tasks.filter(t=>t.error).length+(report.audit?.errors??0);
     warnings+=report.audit?.warnings??0;
     if(!report.complete||!report.tasks.length)blocked++;
    }catch(e){entry.error=String(e.message||e);errors++}
    item.units.push(entry);
   }
   modules.push(item);
  }
  return {status:errors?'FAIL':blocked?'BLOCKED':'PASS',errors,blocked,warnings,modules};
 },library);
 if(pageErrors.length){result.status='FAIL';result.errors+=pageErrors.length;result.pageErrors=pageErrors}
 console.log(JSON.stringify({schema:'fp360.library.preflight.v1',sha256:createHash('sha256').update(raw).digest('hex'),...result,limitations:['No acredita identidad, currículo ni calidad didáctica.','No renderiza, no examina originales binarios y no sustituye revisión visual ni prueba Windows/LMS.','No modifica la biblioteca ni exporta materiales.']},null,2));
 process.exitCode=result.status==='PASS'?0:result.status==='BLOCKED'?2:1;
}finally{
 if(browser)await browser.close();
 if(server.listening)await new Promise(ok=>server.close(ok));
}
