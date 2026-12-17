import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import {evidenceRules,makeSessionPolicy,normalizeSessionPolicy,buildPortfolioHtml,assess} from '../editorial/portfolio.mjs';
import {rules} from '../editorial/practice.mjs';
import {buildExamHtml,assignExam,gradeExam} from '../editorial/exam.mjs';
test('Dos decimales y equivalencia de coma y punto en todos los motores',()=>{
 for(const r of [evidenceRules(),rules()]){
 for(const v of ['84,25','84.25','84','84,2','84.2'])assert.ok(r.number(v)!==null);
 assert.equal(r.number('84,25'),r.number('84.25'));
 for(const v of ['84,251','84.251','1.200,50','1,200.50','1e2','Infinity','84..2'])assert.equal(r.number(v),null);
 }
});
test('Contraseña derivada, política por exportación y código ejecutable',async()=>{
 const password='DocentePrueba-2026!',p=await makeSessionPolicy(true,true,password);
 assert.equal(p.verifier.length,64);assert.equal(p.salt.length,32);assert.ok(!JSON.stringify(p).includes(password));assert.equal(normalizeSessionPolicy(p).calculator,true);
 const next=await makeSessionPolicy(true,true,password);assert.notEqual(next.salt,p.salt);assert.notEqual(next.verifier,p.verifier);
 await assert.rejects(()=>makeSessionPolicy(true,true,'123'),/8 a 128/);
 assert.throws(()=>normalizeSessionPolicy({supervised:true,calculator:false}),/contraseña/);
 const bank=JSON.parse(fs.readFileSync(new URL('../examples/exam-bank.json',import.meta.url),'utf8')),portfolio=JSON.parse(fs.readFileSync(new URL('../examples/portfolio.json',import.meta.url),'utf8'));
 for(const html of [buildExamHtml(bank,'b1','A01',1,'',{},true,p),buildPortfolioHtml(portfolio,'p1',{},true,null,p)]){
  assert.ok(html.includes('fullscreenchange'));assert.ok(html.includes('visibilitychange'));assert.ok(html.includes('PBKDF2'));assert.ok(!html.includes(password));assert.ok(html.includes(p.verifier));new vm.Script(html.match(/<script>([\s\S]*?)<\/script>/)[1]);
 }
});

test('Invalidación de una pregunta: conserva la respuesta, da cero y no aplica doble penalización',async()=>{
 const p=await makeSessionPolicy(true,true,'DocentePrueba-2026!',true);
 assert.equal(p.zeroOnViolation,true);assert.equal(normalizeSessionPolicy({...p,zeroOnViolation:false}).zeroOnViolation,undefined);
 const bank=JSON.parse(fs.readFileSync(new URL('../examples/exam-bank.json',import.meta.url),'utf8'));
 const a=assignExam(bank,'b1','A01',1),e={schema:'fp360.portfolio.evidence.v1',version:a.version,student:'A01',finished:true,answers:a.questions.map(q=>({id:q.id,value:q.correct})),updated:'2026-01-01T10:00:00Z'};
 const incident={id:a.questions[0].id,reason:'salida de pantalla completa',at:e.updated};
 const report=gradeExam(bank,'b1','A01',1,'',{...e,invalidated:[incident]});
 assert.equal(report.summary.correct,a.questions.length-1);assert.equal(report.summary.wrong,0);assert.equal(report.summary.blank,0);assert.equal(report.summary.invalidated,1);assert.equal(report.items[0].points,0);assert.equal(report.items[0].result,'invalidated');assert.deepEqual(report.items[0].invalidation,incident);
 assert.throws(()=>gradeExam(bank,'b1','A01',1,'',{...e,invalidated:[{...incident,id:'unknown'}]}),/invalidaciones/);
 assert.throws(()=>gradeExam(bank,'b1','A01',1,'',{...e,invalidated:[incident,incident]}),/invalidaciones/);
 const d=JSON.parse(fs.readFileSync(new URL('../examples/portfolio.json',import.meta.url),'utf8'));
 const pe={schema:e.schema,version:'p1',student:'A01',finished:true,updated:e.updated,answers:d.activities.map(a=>({id:a.id,value:a.kind==='choice'?a.correct:a.kind==='number'?String(a.answer):null})),invalidated:[{...incident,id:d.activities.find(a=>a.kind==='open').id}]};
 const pr=assess(d,'p1',pe);
 assert.equal(pr.summary.pending,0);assert.equal(pr.items.find(x=>x.invalidation).points,0);assert.equal(pr.items.find(x=>x.invalidation).pending,false);
 const html=buildExamHtml(bank,'b1','A01',1,'',{},true,p);
 assert.ok(html.includes('Actividad invalidada: 0 puntos'));assert.ok(html.includes('"zeroOnViolation":true'));new vm.Script(html.match(/<script>([\s\S]*?)<\/script>/)[1]);
});
