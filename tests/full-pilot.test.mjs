import test from 'node:test';
import assert from 'node:assert/strict';
import {fullPilot} from '../audit/full-pilot.mjs';
import {validatePortfolio,assess} from '../editorial/portfolio.mjs';
import {validateBank,assignExam,gradeExam} from '../editorial/exam.mjs';
import {validatePlanForModule,recordFromEvidence,appendRecord,evaluate,exportCsv,normalizeBook} from '../editorial/gradebook.mjs';
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' != '+b);
test('0441: 5 unidades, 96 horas, 41 CE equiponderados, 60/40 por CE y cinco alumnos',()=>{
 const {m,plan,created}=fullPilot();
 assert.equal(m.units.length,5);assert.equal(m.units.reduce((n,u)=>n+u.hours,0),96);
 assert.deepEqual(plan.outcomes.map(r=>r.criteria.length),[7,9,9,7,9]);
 validatePlanForModule(plan,m);
 for(const ra of plan.outcomes)for(const ce of ra.criteria)near(ra.weight*ce.weight/100,100/41);
 let book={plan,records:[]},serial=0;
 const add=(report,evidence)=>{book=appendRecord(book,recordFromEvidence(report,m,evidence,'rec-'+(++serial),created))};
 for(const [i,u] of m.units.entries()){
  const p=u.portfolioDocs[0],b=u.examDocs[0];validatePortfolio(p.doc);validateBank(b.doc);
  for(const [j,{code:student}] of plan.students.entries()){
   const ev={schema:'fp360.portfolio.evidence.v1',student,version:p.id,finished:true,updated:created,answers:p.doc.activities.map(a=>({id:a.id,value:String(j===3?0:a.answer)}))};
   add(assess(p.doc,p.id,ev),ev);
   if(j===4&&i===4)continue;
   const a=assignExam(b.doc,b.id,student,1,''),delivery={...ev,version:a.version,answers:a.questions.map(q=>({id:q.id,value:j===3||(j===2&&i===3)?(q.correct+1)%q.options.length:q.correct}))};
   add(gradeExam(b.doc,b.id,student,1,'',delivery),delivery);
  }
 }
 const grades=plan.students.map(s=>evaluate(book,s.code));
 near(grades[0].percent,100);near(grades[1].percent,100);near(grades[2].percent,100-40*7/41);near(grades[3].percent,0);assert.equal(grades[4].percent,null);assert.equal(grades[4].pending,9);
 assert.equal(grades[0].passed,true);assert.equal(grades[3].passed,false);assert.equal(grades[4].passed,null);
 assert.equal(book.records.length,49);assert.ok(book.records.every(r=>r.verification==='recalculated'));
 const u=m.units[3],b=u.examDocs[0],student=plan.students[2].code;
 for(const c of b.doc.criteria){
  const a=assignExam(b.doc,b.id,student,2,c.id),e={schema:'fp360.portfolio.evidence.v1',student,version:a.version,finished:true,updated:created,answers:a.questions.map(q=>({id:q.id,value:q.correct}))};
  add(gradeExam(b.doc,b.id,student,2,c.id,e),e);
 }
 near(evaluate(book,student).percent,100);assert.equal(book.records.length,56);
 const saved=normalizeBook(JSON.parse(JSON.stringify(book)));near(evaluate(saved,student).percent,100);
 assert.ok(exportCsv(saved).includes('CONTRASTADA'));
});
