// Local audit, no writes to the original library and no remote calls.
// node audit/grade-library.mjs path/to/library.json
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {assess,validatePortfolio,coverage,evidenceRules} from '../editorial/portfolio.mjs';
import {assignExam,gradeExam,validateBank,bankCoverage} from '../editorial/exam.mjs';
import {validatePlanForModule,appendRecord,recordFromEvidence,evaluate} from '../editorial/gradebook.mjs';

export function simulateLibraryGrades(lib){
 if(lib?.version!==1||!Array.isArray(lib.modules)||!lib.modules.length)throw Error('Biblioteca FP360 inválida.');
 const timestamp='2026-01-01T00:00:00Z',modules=[];
 for(const m of lib.modules){
  const plan=structuredClone(m.gradeBook?.plan);
  validatePlanForModule(plan,m);
  plan.students=Array.from({length:5},(_,i)=>({code:'SIM_'+(i+1),group:'AUDITORIA FICTICIA'}));
  const names=new Set(plan.outcomes.flatMap(r=>r.criteria.flatMap(c=>c.slots.map(s=>s.unit))));
  const units=m.units.filter(u=>names.has(u.unit));
  const instruments=[];
  for(const u of units){
   const slots=plan.outcomes.flatMap(r=>r.criteria.flatMap(c=>c.slots.filter(s=>s.unit===u.unit).map(s=>({ra:r.id,ce:c.id,text:c.text,kind:s.kind}))));
   const find=(kind,collection,validate,cov)=>{
    if(!slots.some(s=>s.kind===kind))return null;
    const matches=(u[collection]||[]).filter(r=>r.id===u.production?.choices?.[kind]);
    if(matches.length!==1)throw Error('Selecciona el maestro '+kind+' de '+u.unit);
    const v=matches[0];validate(v.doc);
    if(v.doc.module!==m.module||v.doc.unit!==u.unit||!cov(v.doc))throw Error('Maestro incompatible: '+kind+' '+u.unit);
    const criteria=kind==='portfolio'?v.doc.outcomes.flatMap(r=>r.criteria.map(c=>({id:c.id,ra:r.id,text:c.text}))):v.doc.criteria;
    if(slots.filter(s=>s.kind===kind).some(s=>!criteria.some(c=>c.id===s.ce&&c.ra===s.ra&&c.text===s.text)))throw Error('CE del plan sin evidencia literal en '+u.unit);
    return v;
   };
   instruments.push({u,portfolio:find('portfolio','portfolioDocs',validatePortfolio,d=>coverage(d).every(c=>c.covered)),exam:find('exam','examDocs',validateBank,d=>bankCoverage(d).every(c=>c.ok))});
  }
  const recovery=instruments.find(x=>x.exam?.doc.policy.attempts>=2),lastExam=instruments.filter(x=>x.exam).at(-1);
  const target=recovery?.exam.doc.criteria[0].id;
  let book={plan,records:[]},id=0;
  const grades=[];
  const add=(report,evidence)=>{book=appendRecord(book,recordFromEvidence(report,m,evidence,'sim-'+(++id),timestamp));};
  const ev=(version,student,answers)=>({schema:'fp360.portfolio.evidence.v1',version,student,finished:true,answers,updated:timestamp});
  for(let i=0;i<5;i++){
   const student=plan.students[i].code;
   for(const x of instruments){
    if(x.portfolio){
     const {id:version,doc:d}=x.portfolio,manual={};
     const targetActivity=x===recovery?d.activities.filter(a=>a.ce===target).sort((a,b)=>b.points-a.points)[0]:null;
     const answers=d.activities.map(a=>{
      let value;
      const bad=i===3||(i===1&&a.kind==='open')||(i===2&&a.id===targetActivity?.id);
      if(a.kind==='open'){value='Respuesta sintética para comprobar el circuito, no evidencia real.';manual[a.id]={points:bad?0:a.rubric.at(-1).points,comment:'Valoración sintética.'};}
      else if(a.kind==='choice')value=bad?(a.correct+1)%a.options.length:a.correct;
      else{
       // The evidence number parser uses decimal strings; choose a legal,
       // non-exponential alternative for deliberately wrong answers.
       const correct=String(a.answer);
       const wrong=[0,1,-1,1000000000,-1000000000].find(v=>Math.abs(v-a.answer)>a.tolerance+Number.EPSILON*Math.max(1,Math.abs(a.answer))*4);
       if(wrong===undefined&&bad)throw Error('No se puede construir una respuesta numérica incorrecta.');
       value=bad?String(wrong):correct;
      }
      return {id:a.id,value};
     });
     const evidence=ev(version,student,answers);add(assess(d,version,evidence,manual),evidence);
    }
    if(x.exam&&!(i===4&&x===lastExam)){
     const {id:version,doc:d}=x.exam,a=assignExam(d,version,student,1,'');
     const evidence=ev(a.version,student,a.questions.map(q=>({id:q.id,value:i===3||(i===2&&x===recovery&&q.ce===target)?(q.correct+1)%q.options.length:q.correct})));
     add(gradeExam(d,version,student,1,'',evidence),evidence);
    }
   }
   const before=evaluate(book,student);
   if(i===2&&recovery){
    const {id:version,doc:d}=recovery.exam,a=assignExam(d,version,student,2,target);
    const evidence=ev(a.version,student,a.questions.map(q=>({id:q.id,value:q.correct})));
    add(gradeExam(d,version,student,2,target,evidence),evidence);
   }
   const after=evaluate(book,student);
   const compact=g=>({percent:g.percent,passed:g.passed,pending:g.pending,passedCE:g.passedCE,totalCE:g.totalCE,outcomes:g.outcomes.map(r=>({id:r.id,percent:r.percent,passed:r.passed}))});
   if(i===0&&Math.abs(after.percent-100)>1e-8)throw Error('Caso perfecto no obtiene 100.');
   if(i===2&&recovery&&after.percent!==null&&before.percent!==null&&after.percent+1e-8<before.percent)throw Error('Recuperación correcta reduce el resultado.');
   if(i===2&&recovery){
    const old=before.outcomes.flatMap(r=>r.criteria),updated=after.outcomes.flatMap(r=>r.criteria);
    if(old.some((c,j)=>c.id!==target&&c.percent!==updated[j].percent))throw Error('Recuperación altera un CE ajeno.');
   }
   if(i===3&&after.percent!==0)throw Error('Caso incorrecto no obtiene 0.');
   if(i===4&&lastExam&&after.pending===0)throw Error('No se detecta la evidencia ausente.');
   grades.push({student,profile:['perfecto','rúbricas abiertas a cero','recuperación selectiva','incorrecto','último examen ausente'][i],before:compact(before),after:compact(after)});
  }
  if(!book.records.every(r=>r.verification==='recalculated'))throw Error('Informe sin contraste.');
  modules.push({module:m.module,units:units.length,criteria:plan.outcomes.reduce((n,r)=>n+r.criteria.length,0),records:book.records.length,recovery:recovery?{unit:recovery.u.unit,criterion:target}:null,grades});
 }
 return {schema:'fp360.library.grade-simulation.v1',status:'PASS',modules,limitations:['Prueba sintética de los motores reales; no evaluación real ni aprobación de currículo.','No renderiza, no prueba interfaz de entrega, ni revisión semántica o Moodle.','No incorpora datos ni calificaciones a la biblioteca.']};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(process.argv.length!==3){console.error('Uso: node audit/grade-library.mjs biblioteca.json');process.exitCode=64;}
 else{
  const raw=await fs.readFile(process.argv[2]);
  if(raw.length>28*1024*1024)throw Error('Biblioteca superior a 28 MiB.');
  const result=simulateLibraryGrades(JSON.parse(raw.toString('utf8').replace(/^\uFEFF/,'')));
  console.log(JSON.stringify({...result,sha256:createHash('sha256').update(raw).digest('hex')},null,2));
 }
}
