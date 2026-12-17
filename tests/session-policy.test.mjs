import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import {evidenceRules,makeSessionPolicy,normalizeSessionPolicy,buildPortfolioHtml} from '../editorial/portfolio.mjs';
import {rules} from '../editorial/practice.mjs';
import {buildExamHtml} from '../editorial/exam.mjs';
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
