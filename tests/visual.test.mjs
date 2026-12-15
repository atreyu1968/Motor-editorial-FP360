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

test('Desde cero: currículo confirmado, primer elemento real y plan sin JSON manual',async()=>{
 const V=await import('../editorial/visual.mjs');
 const c={module:'M',source:'Fuente contrastada',outcomes:[{id:'RA1',text:'Resultado aportado',criteria:[{id:'CE1',text:'Criterio aportado'}]}]};
 const u={unit:'U',curriculum:V.normalizeCurriculum(c),...V.curriculumText(c)},m={module:'M',sources:c.source,units:[u]};
 const p=V.starter(m,u,'portfolio',{title:'Portafolio',instructions:'Resuelve',minimumPerCE:1});assert.equal(p.activities.length,0);
 const d=V.firstItem(p,{id:'a1',ce:'CE1',kind:'number',difficulty:'basic',prompt:'Calcula 2+2',points:1,answer:4,tolerance:0,unit:''});assert.equal(d.activities.length,1);
 const e=V.starter(m,u,'exam',{title:'Banco',minutes:30,penalty:.25,passPercent:50});
 assert.equal(V.firstItem(e,{id:'q1',ce:'CE1',prompt:'Pregunta',options:['A','B'],correct:0}).questions.length,1);
 const rules={moduleMin:50,raMin:50,ceMin:50,requiredCEPercent:0,requireAllRA:true,recovery:'best'};
 const plan=V.planFromCurricula(m,[{code:'A01',group:'G'}],rules,60);
 assert.deepEqual(plan.outcomes[0].criteria[0].slots.map(s=>s.weight),[60,40]);
 m.units.push({...u,unit:'U2'});assert.deepEqual(V.planFromCurricula(m,[{code:'A01',group:'G'}],rules,60).outcomes[0].criteria[0].slots.map(s=>s.weight),[30,20,30,20]);
 m.sources='Nueva fuente';assert.throws(()=>V.confirmedCurriculum(m,u),/cambiado/);
});

test('Generación guiada: currículo exacto, cantidades, política y ausencia de expediente',async()=>{
 const V=await import('../editorial/visual.mjs'),{m,u,portfolio,bank}=pilot();
 u.curriculum={module:m.module,source:m.sources,outcomes:portfolio.outcomes};Object.assign(u,V.curriculumText(u.curriculum));u.selected=['portfolio','test','manual','html'];
 m.gradeBook.records=[{secret:'DATO_RESERVADO'}];
 const spec=V.generationSpec(m,u,'portfolio',{count:portfolio.activities.length,minimum:portfolio.minimumPerCE});
 assert.ok(!spec.prompt.includes('DATO_RESERVADO'));assert.ok(!spec.prompt.includes('FICTICIO_'));
 assert.equal(V.verifyGeneration(spec,portfolio).title,portfolio.title);
 const bad=structuredClone(portfolio);bad.outcomes[0].criteria[0].text='Texto cambiado';assert.throws(()=>V.verifyGeneration(spec,bad),/CE literales/);
 assert.throws(()=>V.generationSpec(m,u,'portfolio',{count:1,minimum:2}),/mínimo/);
 const ex=V.generationSpec(m,u,'exam',{count:bank.questions.length,quota:2,...bank.policy});
 assert.equal(V.verifyGeneration(ex,bank).title,bank.title);
 assert.throws(()=>V.verifyGeneration(ex,{...bank,policy:{...bank.policy,penalty:0}}),/política/);
 const stamp=V.generationContext(m,u);u.scenario='Modificado';assert.notEqual(stamp,V.generationContext(m,u));
});
