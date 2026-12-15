import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {prepareBatch,openActivities,validatePayload,reviewPrompt,parseProposal,teacherDecision,applicableAudit} from '../editorial/review.mjs';
import {assess} from '../editorial/portfolio.mjs';
const d=JSON.parse(fs.readFileSync(new URL('../examples/portfolio.json',import.meta.url),'utf8'));
const e={schema:'fp360.portfolio.evidence.v1',version:'p1',student:'PRIVATE_STUDENT_01',finished:true,answers:[{id:'a1',value:1},{id:'a2',value:'40'},{id:'a3',value:'Comprobación razonada'}],updated:'2026-01-01T10:00:00Z'};
const batch=()=>prepareBatch(d,'p1',e,['a3']);
const response={schema:'fp360.review.proposal.v1',items:[{ref:'T1',points:3,reason:'Explicación parcial',feedback:'Añade la comprobación'}]};
const origin={method:'api',provider:'Gemini',model:'modelo-ficticio',at:'2026-01-01T10:00:00Z'};
test('Minimización: solo abiertas seleccionadas, sin código de alumno ni versión',()=>{
 const b=batch(),p=validatePayload(JSON.stringify(b.payload),b.bindings),s=reviewPrompt(p);
 assert.ok(!s.includes(e.student));assert.ok(!s.includes('"version"'));assert.ok(!s.includes('"a1"'));assert.ok(!s.includes('"a2"'));
 assert.equal(openActivities(d,'p1',e).length,1);assert.throws(()=>prepareBatch(d,'p1',e,['a1']));assert.throws(()=>prepareBatch(d,'p1',e,['a3','a3']));assert.throws(()=>openActivities(d,'p1',{...e,finished:false}));
});
test('Bloquea patrones de identificación, campos extra y cambios de niveles',()=>{
 const b=batch(),x=structuredClone(b.payload);x.items[0].answer='Correo: ejemplo@example.org';assert.throws(()=>validatePayload(JSON.stringify(x),b.bindings),/identificadores/);
 x.items[0].answer='[dato suprimido]';assert.ok(validatePayload(JSON.stringify(x),b.bindings));
 x.items[0].rubric[1].points=4;assert.throws(()=>validatePayload(JSON.stringify(x),b.bindings),/Puntuaciones/);
 assert.throws(()=>validatePayload(JSON.stringify({...b.payload,student:'A01'}),b.bindings));
});
test('Propuesta estricta y sin calificación automática',()=>{
 const b=batch(),p=parseProposal(JSON.stringify(response),b.bindings);assert.equal(p[0].points,3);
 assert.equal(assess(d,'p1',e).summary.percent,null);
 assert.throws(()=>parseProposal(JSON.stringify({...response,items:[{...response.items[0],points:4}]}),b.bindings));
 assert.throws(()=>parseProposal(JSON.stringify({...response,items:[]}),b.bindings));
 assert.throws(()=>teacherDecision(d,'p1',e,{},b.bindings[0],p[0],3,'',origin));
});
test('Cinco decisiones ficticias; permite discrepancia humana y excluye trazabilidad obsoleta',()=>{
 const b=batch(),p=response.items[0];
 for(const [i,points] of [0,3,5,3,0].entries()){
  const delivery={...e,student:'FICTICIO_'+i},r=teacherDecision(d,'p1',delivery,{},b.bindings[0],p,points,'Revisión docente '+i,origin);
  assert.equal(assess(d,'p1',delivery,r.manual).summary.percent,(5+points)*10);
  assert.equal(r.audit.decision,points===3?'nivel aceptado':'nivel modificado');
  assert.equal(applicableAudit(r.manual,[r.audit]).length,1);
  assert.equal(applicableAudit({a3:{points,comment:'Otra decisión'}},[r.audit]).length,0);
 }
});
