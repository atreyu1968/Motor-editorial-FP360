import test from 'node:test';
import assert from 'node:assert/strict';
import {suggestLearningProfile,normalizeLearningProfile,effectiveLearningProfile,didacticInstructions,generationContext} from '../editorial/visual.mjs';
test('Grado Básico: propuesta juvenil, colorida, guiada y no infantil',()=>{
 const m={cycle:'CFGB Servicios Administrativos'},u={};
 const p=suggestLearningProfile(m);assert.equal(p.level,'basic');assert.equal(p.support,'high');
 for(const id of ['manual','infographic']){const prompt=didacticInstructions(m,u,id);assert.match(prompt,/divertida, juvenil y colorida/);assert.match(prompt,/sin infantilizar/);assert.match(prompt,/no depend/i);}
 assert.match(didacticInstructions(m,u,'manual'),/ejemplos completos resueltos/);
 assert.match(didacticInstructions(m,u,'infographic'),/una idea o procedimiento por lámina/);
});
test('Grado Medio y Superior, perfiles heredados y anulaciones por unidad',()=>{
 const m={cycle:'CFGM Gestión Administrativa'},u={};assert.equal(suggestLearningProfile(m).level,'intermediate');
 assert.equal(suggestLearningProfile({cycle:'CFGS Administración y Finanzas'}).level,'advanced');
 m.learningProfile={...suggestLearningProfile(m),examples:5};assert.equal(effectiveLearningProfile(m,u).examples,5);
 u.learningProfile={...m.learningProfile,level:'basic',language:'plain'};assert.equal(effectiveLearningProfile(m,u).level,'basic');
 assert.notEqual(generationContext(m,u),generationContext(m,{}));
 assert.match(didacticInstructions(m,u,'exam'),/no la exigencia curricular/);
 assert.throws(()=>normalizeLearningProfile({...u.learningProfile,examples:20}),/inválido/);
});
