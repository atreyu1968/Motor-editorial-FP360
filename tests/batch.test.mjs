import test from 'node:test';
import assert from 'node:assert/strict';
import {pilot} from '../audit/pilot-fixture.mjs';
import {curriculumText,createBatch,batchRequest,acceptBatch,normalizeBatch,batchProgress,finishBatch} from '../editorial/visual.mjs';
import {assignExam} from '../editorial/exam.mjs';
const setup=()=>{const {m,u,portfolio}=pilot();u.curriculum={module:m.module,source:m.sources,outcomes:portfolio.outcomes};Object.assign(u,curriculumText(u.curriculum));u.selected=['portfolio','test'];return {m,u}};
const response=(b,r)=>({schema:'fp360.batch.response.v1',request:r.id,items:r.slots.map((x,i)=>b.kind==='portfolio'?{...x,kind:'number',difficulty:'basic',prompt:'Cálculo ficticio '+x.id,points:1,answer:i,tolerance:0,unit:''}:{...x,prompt:'Pregunta ficticia '+x.id,options:['A','B','C','D'],correct:0})});
test('100 actividades: 7 lotes, conservación exacta, reanudación y cobertura',()=>{
 const {m,u}=setup();let b=createBatch(m,u,'portfolio',{count:100,minimum:10},15,'test','Portafolio ficticio','Resuelve');let rounds=0;
 while(!batchProgress(b).complete){const r=batchRequest(b,m,u),previous=structuredClone(b.items);b=acceptBatch(b,m,u,JSON.stringify(response(b,r)));assert.deepEqual(b.items.slice(0,previous.length),previous);b=normalizeBatch(JSON.parse(JSON.stringify(b)));rounds++}
 const d=finishBatch(b,m,u);assert.equal(d.activities.length,100);assert.equal(rounds,7);assert.deepEqual(batchProgress(b).criteria.map(c=>c.accepted),[50,50]);
});
test('300 preguntas, 3 intentos de 100 sin repetición, 10 lotes',()=>{
 const {m,u}=setup();let b=createBatch(m,u,'exam',{count:300,quota:50,attempts:3,minutes:60,penalty:.5,passPercent:70,noRepeat:true},30,'test2','Banco ficticio');
 while(!batchProgress(b).complete){const r=batchRequest(b,m,u);b=acceptBatch(b,m,u,JSON.stringify(response(b,r)))}
 const d=finishBatch(b,m,u);const ids=[1,2,3].flatMap(a=>assignExam(d,'v1','A01',a,'').questions.map(q=>q.id));assert.equal(ids.length,300);assert.equal(new Set(ids).size,300);
});
test('Rechazo transaccional de duplicados, lote anterior, CE cambiado, truncamiento y contexto',()=>{
 const {m,u}=setup();let b=createBatch(m,u,'portfolio',{count:5,minimum:1},2,'test3','Portafolio','Resuelve');let r=batchRequest(b,m,u),p=response(b,r);assert.throws(()=>finishBatch(b,m,u),/pendientes/);
 b=acceptBatch(b,m,u,JSON.stringify(p));assert.throws(()=>acceptBatch(b,m,u,JSON.stringify(p)),/otro lote/);
 r=batchRequest(b,m,u);p=response(b,r);p.items[0].prompt=b.items[0].prompt.toUpperCase()+' ';assert.throws(()=>acceptBatch(b,m,u,JSON.stringify(p)),/duplicado/);assert.equal(b.items.length,2);
 p=response(b,r);p.items[0].ce='inventado';assert.throws(()=>acceptBatch(b,m,u,JSON.stringify(p)),/asignación/);
 p=response(b,r);p.items.pop();assert.throws(()=>acceptBatch(b,m,u,JSON.stringify(p)),/incompleta/);
 u.scenario='Cambiado';assert.throws(()=>batchRequest(b,m,u),/Contexto modificado/);
});
