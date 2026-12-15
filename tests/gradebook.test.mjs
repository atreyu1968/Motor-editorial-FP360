import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {validatePlan,validatePlanForModule,recordFromReport,recordFromEvidence,indexEvidence,appendRecord,evaluate,exportCsv,normalizeBook} from '../editorial/gradebook.mjs';
import {assess} from '../editorial/portfolio.mjs';
import {assignExam,gradeExam} from '../editorial/exam.mjs';
const read=n=>JSON.parse(fs.readFileSync(new URL('../examples/'+n,import.meta.url),'utf8'));
const plan=read('grade-plan.json'),pf=read('portfolio.json'),bank=read('exam-bank.json');
const m={module:plan.module,units:[{unit:'Unidad ficticia',portfolioDocs:[{id:'p1',doc:pf}],examDocs:[{id:'b1',doc:bank}]}]};
const date='2026-01-01T10:00:00Z';
function rec(id,student,kind,a,b,extra={}){return {id,kind,source:kind==='portfolio'?'p1':'b1',version:kind==='portfolio'?'p1':id,student,unit:'Unidad ficticia',attempt:kind==='portfolio'?0:1,scope:'',imported:date,scores:[{ra:'RA1',ce:'RA1.a',text:'Criterio ficticio A.',percent:a},{ra:'RA1',ce:'RA1.b',text:'Criterio ficticio B.',percent:b}],...extra}}
test('Cinco alumnos: ponderaciones, pendientes y umbrales configurables',()=>{
 let b={plan,records:[]};
 for(const [i,p,e] of [[1,90,80],[2,50,50],[3,100,0],[4,20,20],[5,70,null]]){
 const student='A0'+i;b=appendRecord(b,rec('p'+i,student,'portfolio',p,p));if(e!==null)b=appendRecord(b,rec('e'+i,student,'exam',e,e))}
 assert.equal(evaluate(b,'A01').percent,86);assert.equal(evaluate(b,'A01').passed,true);assert.equal(evaluate(b,'A02').passed,true);assert.equal(evaluate(b,'A03').percent,60);assert.equal(evaluate(b,'A04').passed,false);assert.equal(evaluate(b,'A05').passed,null);assert.equal(evaluate(b,'A05').percent,null);
 assert.equal(normalizeBook(JSON.parse(JSON.stringify(b))).records.length,9);assert.ok(exportCsv(b).includes('PENDIENTE'));
});
test('Recuperaciones, revisión y criterio no superado aun con media suficiente',()=>{
 let b={plan,records:[]};b=appendRecord(b,rec('p','A01','portfolio',100,20));b=appendRecord(b,rec('e','A01','exam',100,20));assert.equal(evaluate(b,'A01').passed,false);
 b=appendRecord(b,rec('r','A01','exam',100,100,{scope:'RA1.b',scores:[{ra:'RA1',ce:'RA1.b',text:'Criterio ficticio B.',percent:100}]}));assert.equal(evaluate(b,'A01').passed,true);
 b=appendRecord(b,rec('revision','A01','exam',0,0,{version:'r',scope:'RA1.b',scores:[{ra:'RA1',ce:'RA1.b',text:'Criterio ficticio B.',percent:0}]}));assert.equal(evaluate(b,'A01').passed,false);
 assert.throws(()=>appendRecord(b,rec('dup','A01','exam',0,0,{version:'r',scope:'RA1.b',scores:[{ra:'RA1',ce:'RA1.b',text:'Criterio ficticio B.',percent:0}]})),/registrado/);
});
test('Importa informes reales del corrector y rechaza totales alterados o pendientes',()=>{
 const e={schema:'fp360.portfolio.evidence.v1',version:'p1',student:'A01',finished:true,answers:[{id:'a1',value:1},{id:'a2',value:'40'},{id:'a3',value:'Justificación'}],updated:date};
 const p=assess(pf,'p1',e,{a3:{points:3,comment:'Parcial'}});
 assert.equal(recordFromReport(p,m,'pR',date).scores[1].percent,60);
 assert.throws(()=>recordFromReport(assess(pf,'p1',e),m,'pending',date));
 assert.throws(()=>recordFromReport({...p,criteria:p.criteria.map(x=>({...x,percent:0}))},m,'bad',date));
 const a=assignExam(bank,'b1','A01',1,'');const delivery={schema:'fp360.portfolio.evidence.v1',version:a.version,student:'A01',finished:true,answers:a.questions.map(q=>({id:q.id,value:q.correct})),updated:date};
 const r=gradeExam(bank,'b1','A01',1,'',delivery);
 assert.ok(recordFromReport(r,m,'eR',date).scores.every(x=>x.percent===100));
 assert.throws(()=>recordFromReport({...r,student:'A02'},m,'bad',date));
});
test('Plan exige pesos completos, unidad válida y códigos únicos; CSV neutraliza fórmulas',()=>{
 validatePlanForModule(plan,m);assert.throws(()=>validatePlan({...plan,students:[...plan.students,plan.students[0]]}));assert.throws(()=>validatePlanForModule(plan,{...m,units:[]}));
 const bad=structuredClone(plan);bad.outcomes[0].criteria[0].slots[0].weight=10;assert.throws(()=>validatePlan(bad),/100/);
 const p=structuredClone(plan);p.students[0].group='=1+1';assert.ok(exportCsv({plan:p,records:[]}).includes("'=1+1"));
});

test('Contraste independiente detecta una puntuación objetiva manipulada aunque sus totales sean coherentes',()=>{
 const e={schema:'fp360.portfolio.evidence.v1',version:'p1',student:'A01',finished:true,answers:[{id:'a1',value:1},{id:'a2',value:'40'},{id:'a3',value:'Justificación'}],updated:date};
 const p=assess(pf,'p1',e,{a3:{points:3,comment:'Parcial'}});
 const other=structuredClone(e);other.answers[0].value=0;
 const falsified=assess(pf,'p1',other,{a3:{points:3,comment:'Parcial'}});
 assert.equal(recordFromReport(falsified,m,'x',date).verification,'report-only');
 assert.throws(()=>recordFromEvidence(falsified,m,e,'x',date),/no coincide/);
 const r=recordFromEvidence(p,m,e,'verified',date);assert.equal(r.verification,'recalculated');
 const b=appendRecord({plan,records:[recordFromReport(p,m,'old',date)]},r);
 assert.throws(()=>appendRecord(b,recordFromReport(falsified,m,'downgrade',date)),/No se puede/);
 assert.equal(normalizeBook(JSON.parse(JSON.stringify(b))).records.length,2);
 assert.ok(exportCsv(b).includes('CONTRASTADA'));
});
test('Contraste de examen, entregas ajenas y duplicadas',()=>{
 const a=assignExam(bank,'b1','A01',1,'');
 const e={schema:'fp360.portfolio.evidence.v1',version:a.version,student:'A01',finished:true,answers:a.questions.map(q=>({id:q.id,value:q.correct})),updated:date};
 const r=gradeExam(bank,'b1','A01',1,'',e);
 assert.equal(recordFromEvidence(r,m,e,'e',date).verification,'recalculated');
 const wrong=structuredClone(e);wrong.answers[0].value=null;
 assert.throws(()=>recordFromEvidence(r,m,wrong,'x',date),/no coincide/);
 assert.throws(()=>recordFromEvidence(r,m,{...e,student:'A02'},'x',date),/otro alumno/);
 assert.equal(indexEvidence([e]).get(r),e);
 assert.throws(()=>indexEvidence([e,wrong]).get(r),/Varias entregas/);
});
test('Recuperación última registrada, texto CE cambiado y evidencias pendientes',()=>{
 const p=structuredClone(plan);p.rules.recovery='latest';
 let b={plan:p,records:[]};b=appendRecord(b,rec('p','A01','portfolio',100,100));b=appendRecord(b,rec('e','A01','exam',100,100));b=appendRecord(b,rec('r','A01','exam',100,0,{scope:'RA1.b',scores:[{ra:'RA1',ce:'RA1.b',text:'Criterio ficticio B.',percent:0}]}));
 assert.equal(evaluate(b,'A01').outcomes[0].criteria[1].percent,60);
 p.outcomes[0].criteria[1].text='Criterio modificado';
 assert.equal(evaluate(b,'A01').percent,null);
});
