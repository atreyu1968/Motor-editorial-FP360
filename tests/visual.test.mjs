import test from 'node:test';
import assert from 'node:assert/strict';
import {pilot} from '../audit/pilot-fixture.mjs';
import {fullPilot} from '../audit/full-pilot.mjs';
import {editItem,editPolicy,editPlan} from '../editorial/visual.mjs';
test('Edición de actividades sin mutar el maestro, incluida rúbrica y validación',()=>{
 const {portfolio:p}=pilot(),a=p.activities[0],updated=editItem(p,a.id,{...a,answer:85});
 assert.equal(updated.activities[0].answer,85);assert.equal(p.activities[0].answer,84);
 assert.throws(()=>editItem(p,null,a));assert.throws(()=>editItem(p,'unknown',a));
 const b=editItem(p,null,{...a,id:'new',prompt:'Nuevo ítem'});assert.equal(b.activities.length,p.activities.length+1);
 assert.deepEqual(editItem(b,'new',null),p);
 assert.throws(()=>editItem(p,'p4',{...p.activities[3],rubric:[{points:0,description:'No'}]}));
});
test('Banco: edición de preguntas y política conserva contrato',()=>{
 const {bank:b}=pilot(),q=b.questions[0];assert.throws(()=>editItem(b,q.id,{...q,correct:99}));
 const d=editItem(b,q.id,{...q,prompt:'Enunciado revisado'});assert.equal(d.questions[0].prompt,'Enunciado revisado');assert.notEqual(b.questions[0].prompt,d.questions[0].prompt);
 const quotas=Object.fromEntries(b.criteria.map(c=>[c.id,1]));
 assert.equal(editPolicy(b,{...b.policy,attempts:1},quotas).criteria[0].perAttempt,1);
 assert.throws(()=>editPolicy(b,{...b.policy,attempts:0},quotas));
});
test('Plan: pesos exactos por CE, 60/40 por CE, sin cambiar textos ni asignaciones',()=>{
 const {plan:p}=fullPilot(),d=editPlan(p,{...p.rules,requiredCEPercent:80},{equal:true,portfolioPercent:60});
 assert.equal(d.rules.requiredCEPercent,80);assert.equal(p.rules.requiredCEPercent,0);
 for(const r of d.outcomes)for(const c of r.criteria){assert.ok(Math.abs(r.weight*c.weight/100-100/41)<1e-8);assert.deepEqual(c.slots.map(s=>s.weight),[60,40])}
 const bad=structuredClone(p);bad.outcomes[0].criteria[0].slots=[{...bad.outcomes[0].criteria[0].slots[0],weight:100}];assert.throws(()=>editPlan(bad,bad.rules,{portfolioPercent:60}),/no tiene ambos/);
});
