import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {validatePortfolio,coverage,studentDocument,buildPortfolioHtml,assess} from '../editorial/portfolio.mjs';
const d=JSON.parse(fs.readFileSync(new URL('../examples/portfolio.json',import.meta.url),'utf8'));
const e={schema:'fp360.portfolio.evidence.v1',version:'p1',student:'A01',finished:true,answers:[{id:'a1',value:1},{id:'a2',value:'40,00'},{id:'a3',value:'Comprobación razonada'}],updated:'2026-01-01T10:00:00Z'};
test('Cobertura curricular y bloqueo de exportación si faltan actividades',()=>{
 assert.deepEqual(coverage(d).map(c=>c.count),[2,1]);
 assert.throws(()=>studentDocument({...d,minimumPerCE:2},'p1'),/Cobertura/);
 assert.throws(()=>validatePortfolio({...d,activities:[...d.activities,{...d.activities[0]}]}),/duplicada/);
 assert.throws(()=>validatePortfolio({...d,activities:[{...d.activities[0],ce:'NO'}]}),/CE no declarado/);
});
test('HTML del alumno no incluye claves, tolerancias, soluciones o rúbricas',()=>{
 const pub=studentDocument(d,'p1');
 for(const a of pub.activities)for(const k of ['correct','answer','tolerance','rubric','solution'])assert.ok(!Object.hasOwn(a,k));
 const h=buildPortfolioHtml(d,'p1');assert.ok(!h.includes('SOLUCION_PRIVADA_123'));assert.ok(!h.includes('"correct":'));assert.ok(!h.includes('"tolerance":'));assert.ok(!h.includes('"rubric":'));
 new vm.Script(h.match(/<script>([\s\S]*?)<\/script>/)[1]);
});
test('Puntuación separada por CE y RA; abiertas pendientes hasta revisión',()=>{
 const r=assess(d,'p1',e);assert.equal(r.criteria[0].percent,100);assert.equal(r.criteria[1].percent,null);assert.equal(r.summary.percent,null);
 const final=assess(d,'p1',e,{a3:{points:3,comment:'Justificación parcial'}});assert.equal(final.summary.percent,80);assert.equal(final.outcomes[0].percent,80);assert.equal(final.criteria[1].percent,60);
 assert.throws(()=>assess(d,'p1',e,{a3:{points:4,comment:'No corresponde a nivel'}}));
 assert.throws(()=>assess(d,'p1',e,{a1:{points:2,comment:'No es abierta'}}));
});
test('Rechaza entregas ajenas, incompletas o alteraciones de estructura',()=>{
 assert.throws(()=>assess(d,'p1',{...e,version:'p2'}));
 assert.throws(()=>assess(d,'p1',{...e,finished:false}));
 assert.throws(()=>assess(d,'p1',{...e,answers:e.answers.slice(1)}));
 assert.throws(()=>assess(d,'p1',{...e,answers:[{id:'a1',value:9},...e.answers.slice(1)]}));
});

test('Fases independientes: simulación mixta, pistas, soluciones formativas y evaluación reservada',async()=>{
 const {validatePractice,rules}=await import('../editorial/practice.mjs');
 const criteria=d.outcomes.flatMap(r=>r.criteria);
 const q={id:'learn1',kind:'simulation',prompt:'Simulación formativa independiente',criteria:criteria.map(c=>c.id),hint:'Revisa los datos del documento',feedback:'Contrasta el cálculo y la decisión',fields:[{label:'Importe',answer:107,tolerance:0.01,unit:'EUR'},{kind:'choice',label:'Actuación',options:['Registrar','Archivar sin revisar'],correct:0}]};
 const learning={schema:'fp360.practice.v1',module:d.module,unit:d.unit,title:'Aprendizaje',intro:'Practica sin nota',criteria,questions:[q]};
 validatePractice(learning);const p=rules();
 assert.equal(p.score([q],[['107',null]]).answered,0);
 assert.equal(p.score([q],[['100',1]]).correct,0);
 assert.equal(p.score([q],[['107',0]]).correct,1);
 const pub=studentDocument(d,'p1',learning);
 assert.equal(pub.lockAnswers,true);assert.equal(pub.learning.questions.length,1);
 assert.ok(pub.activities.every(a=>!Object.hasOwn(a,'correct')&&!Object.hasOwn(a,'answer')&&!Object.hasOwn(a,'solution')));
 assert.throws(()=>studentDocument(d,'p1',{...learning,questions:[{...q,prompt:d.activities[0].prompt}]}),/repetida/);
 const html=buildPortfolioHtml(d,'p1',{},true,learning);assert.ok(!html.includes('SOLUCION_PRIVADA_123'));new vm.Script(html.match(/<script>([\s\S]*?)<\/script>/)[1]);
 const result=assess(d,'p1',e,{a3:{points:3,comment:'Justificación parcial'}});assert.equal(result.summary.percent,80);assert.equal(result.feedback.length,3);
});
