import test from 'node:test';
import assert from 'node:assert/strict';
import {pilot} from '../audit/pilot-fixture.mjs';
import {assess} from '../editorial/portfolio.mjs';
import {assignExam,gradeExam} from '../editorial/exam.mjs';
import {recordFromReport,appendRecord,evaluate} from '../editorial/gradebook.mjs';
test('Piloto: enunciados sin resultados anticipados y supuesto resuelto coherente',()=>{
 const {u,portfolio,bank,caseText}=pilot();
 for(const s of [portfolio.instructions,u.practiceDocs[0].doc.intro,...bank.questions.map(q=>q.prompt),...u.editorialDocs.filter(r=>['activities','case'].includes(r.doc.type)).map(r=>r.doc.sections[0].blocks[0].text)]){
  assert.match(s,/10 unidades a 120 euros/);assert.match(s,/7 %/);assert.doesNotMatch(s,/84 euros|1\.284 euros|1\.200 euros/);
 }
 assert.match(caseText,/1\.200 euros/);assert.match(caseText,/84 euros/);assert.match(caseText,/1\.284 euros/);
});
test('Piloto: recuperación cambia una no superación real a una propuesta superada',()=>{
 const {m,plan,portfolio,bank}=pilot(),student=plan.students[2].code,updated='2026-03-26T12:00:00Z';
 const ev={schema:'fp360.portfolio.evidence.v1',student,version:'portfolio1',finished:true,updated,answers:[{id:'p1',value:'84'},{id:'p2',value:'1284'},{id:'p3',value:1},{id:'p4',value:'Respuesta ficticia'}]};
 let b={plan,records:[]};b=appendRecord(b,recordFromReport(assess(portfolio,'portfolio1',ev,{p4:{points:3,comment:'Parcial'}}),m,'p',updated));
 const a=assignExam(bank,'bank1',student,1,''),e={...ev,version:a.version,answers:a.questions.map(q=>({id:q.id,value:q.ce==='PILOTO-CE2'?(q.correct+1)%q.options.length:q.correct}))};
 b=appendRecord(b,recordFromReport(gradeExam(bank,'bank1',student,1,'',e),m,'e',updated));
 const before=evaluate(b,student);assert.equal(before.passed,false);assert.equal(before.passedCE,1);
 const r=assignExam(bank,'bank1',student,2,'PILOTO-CE2'),re={...ev,version:r.version,answers:r.questions.map(q=>({id:q.id,value:q.correct}))};
 b=appendRecord(b,recordFromReport(gradeExam(bank,'bank1',student,2,'PILOTO-CE2',re),m,'r',updated));
 const after=evaluate(b,student);assert.equal(after.percent,94);assert.equal(after.passed,true);
});
