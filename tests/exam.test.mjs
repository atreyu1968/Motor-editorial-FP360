import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {validateBank,bankCoverage,assignExam,gradeExam,buildExamHtml,objectiveVariety} from '../editorial/exam.mjs';
const d=JSON.parse(fs.readFileSync(new URL('../examples/exam-bank.json',import.meta.url),'utf8'));
test('Cuotas, banco de 300, intentos sin repetición y recuperación específica',()=>{
 const big={...d,criteria:[{ra:'RA1',id:'CE1',text:'Criterio ficticio',perAttempt:100}],questions:Array.from({length:300},(_,i)=>({id:'q'+i,ce:'CE1',prompt:'Pregunta '+i,options:['A','B','C','D'],correct:0}))};
 assert.equal(bankCoverage(big)[0].required,300);const all=[1,2,3].flatMap(a=>assignExam(big,'b1','A01',a).questions.map(q=>q.id));assert.equal(new Set(all).size,300);
 assert.equal(assignExam(d,'b1','A01',2,'RA1.b').questions.length,1);
 assert.throws(()=>assignExam({...d,questions:d.questions.slice(0,8)},'b1','A01',1),/insuficiente/);
 assert.throws(()=>assignExam(d,'b1','A01',4));
});
test('Selección reproducible, opciones reordenadas y ausencia de soluciones en HTML',()=>{
 const a=assignExam(d,'b1','A01',1);assert.deepEqual(a,assignExam(d,'b1','A01',1));
 for(const q of a.questions){const original=d.questions.find(x=>x.id===q.id);assert.equal(q.options[q.correct],original.options[original.correct])}
 const html=buildExamHtml(d,'b1','A01',1,'');assert.ok(html.includes('PRUEBA OBJETIVA'));assert.ok(!html.includes('"correct":'));assert.ok(!html.includes('"questions":'));new vm.Script(html.match(/<script>([\s\S]*?)<\/script>/)[1]);
});
test('Penalización, blanco, umbral y resultados por CE/RA',()=>{
 const a=assignExam(d,'b1','A01',1),e={schema:'fp360.portfolio.evidence.v1',version:a.version,student:'A01',finished:true,answers:a.questions.map((q,i)=>({id:q.id,value:i===0?q.correct:i===1?(q.correct+1)%q.options.length:null})),updated:'2026-01-01T10:00:00Z'};
 const r=gradeExam(d,'b1','A01',1,'',e);assert.equal(r.summary.correct,1);assert.equal(r.summary.wrong,1);assert.equal(r.summary.blank,1);assert.equal(r.summary.percent,25);assert.equal(r.summary.passed,false);
 assert.throws(()=>gradeExam(d,'b1','A02',1,'',e));assert.throws(()=>gradeExam(d,'b1','A01',2,'',e));assert.throws(()=>gradeExam(d,'b1','A01',1,'',{...e,finished:false}));
});
test('Rechaza duplicados textuales, claves inválidas y reglas fuera de límites',()=>{
 assert.throws(()=>validateBank({...d,questions:[...d.questions,{...d.questions[0],id:'extra'}]}),/duplicado/);
 assert.throws(()=>validateBank({...d,policy:{...d.policy,penalty:2}}));
 assert.throws(()=>validateBank({...d,questions:[{...d.questions[0],correct:5}]}));
});

test('Siete modalidades objetivas, aleatorización, penalización y ausencia de claves',()=>{
 const make=(id,kind,fields)=>({id,ce:'CE1',kind,prompt:'Actividad '+id,...fields});
 const questions=[
  make('q1','choice',{options:['A','B','C'],correct:0}),
  make('q2','boolean',{options:['Verdadero','Falso'],correct:1}),
  make('q3','multi',{options:['A','B','C','D'],correct:[0,2]}),
  make('q4','number',{answer:84,tolerance:.01,unit:'EUR'}),
  make('q5','order',{options:['A','B','C'],correct:[2,0,1]}),
  make('q6','matching',{left:['Factura','Pedido'],right:['Solicitud','Justificante'],correct:[1,0]}),
  make('q7','short',{accepted:['Cuenta 572','572']})
 ];
 const mixed={...d,criteria:[{ra:'RA1',id:'CE1',text:'CE ficticio',perAttempt:7}],policy:{...d.policy,attempts:1,penalty:.5},questions};
 assert.equal(objectiveVariety(mixed).types,7);
 const a=assignExam(mixed,'mixed1','A01',1);
 const e={schema:'fp360.portfolio.evidence.v1',version:a.version,student:'A01',finished:true,answers:a.questions.map(q=>({id:q.id,value:q.kind==='number'?'84,005':q.kind==='short'?'  CUENTA 572 ':q.kind==='multi'?[...q.correct].reverse():q.correct})),updated:'2026-01-01T10:00:00Z'};
 assert.equal(gradeExam(mixed,'mixed1','A01',1,'',e).summary.percent,100);
 e.answers.find(x=>x.id==='q4').value='83';
 e.answers.find(x=>x.id==='q3').value=null;
 const result=gradeExam(mixed,'mixed1','A01',1,'',e);
 assert.equal(result.summary.correct,5);assert.equal(result.summary.wrong,1);assert.equal(result.summary.blank,1);assert.equal(result.summary.raw,4.5);assert.equal(result.summary.percent,64.29);
 e.answers.find(x=>x.id==='q5').value=[0,null,null];
 assert.equal(gradeExam(mixed,'mixed1','A01',1,'',e).summary.wrong,2);
 const html=buildExamHtml(mixed,'mixed1','A01',1,'');
 for(const k of ['"correct":','"answer":','"accepted":','"tolerance":'])assert.ok(!html.includes(k));
 new vm.Script(html.match(/<script>([\s\S]*?)<\/script>/)[1]);
 assert.throws(()=>validateBank({...mixed,questions:[...questions.slice(0,2),{...questions[2],correct:[0,0]}]}),/repetidos/);
 const twice={...mixed,policy:{...mixed.policy,attempts:2,noRepeat:true},criteria:[{...mixed.criteria[0],perAttempt:3}]};
 const first=assignExam(twice,'mixed2','A01',1),second=assignExam(twice,'mixed2','A01',2);
 assert.equal(new Set([...first.questions,...second.questions].map(q=>q.id)).size,6);
 assert.equal(new Set(first.questions.map(q=>questions.find(x=>x.id===q.id).kind)).size,3);
});
