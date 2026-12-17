import test from 'node:test';
import assert from 'node:assert/strict';
import {suggestVisualProfile,normalizeVisualProfile,graphicPrompt,graphicRoles,artDirections} from '../editorial/visual.mjs';
const m={family:'Administración y Gestión',cycle:'CFGM Gestión Administrativa',module:'Técnica Contable',code:'0441',identity:'create'};
const u={unit:'Compras a crédito',contents:'Facturas y contabilización del IGIC',scenario:'Supuesto ficticio de proveedores'};
test('Perfiles diferenciados, editables y extensibles',()=>{
 const a=suggestVisualProfile(m.family),b=suggestVisualProfile('Agraria'),c=suggestVisualProfile('Familia importada');
 assert.notDeepEqual(a.palette,b.palette);
 assert.equal(a.palette[0],'#103B62');
 assert.ok(c.motifs.includes('módulo'));
 a.palette[0]='#ABCDEF';assert.equal(suggestVisualProfile(m.family).palette[0],'#103B62');
 assert.deepEqual(normalizeVisualProfile(a),a);
 assert.throws(()=>normalizeVisualProfile({...a,palette:['red','#000000','#FFFFFF']}),/inválido/);
 assert.throws(()=>normalizeVisualProfile({...a,motifs:' '}),/motivos/);
});
test('Brief por pieza, ámbito, contenido y dirección artística',()=>{
 const p={...suggestVisualProfile(m.family),direction:'technical'};
 const cover=graphicPrompt(m,u,'cover','unit','Factura y libro diario',p);
 assert.match(cover,/210 × 297 mm/);assert.match(cover,/100 %/);assert.match(cover,/Compras a crédito/);assert.match(cover,/IGIC/);assert.match(cover,/Ilustración técnica original/);
 assert.match(graphicPrompt(m,u,'header','unit','',p),/210 × 15 mm/);
 assert.match(graphicPrompt(m,u,'footer','unit','',p),/210 × 12 mm/);
 const institution=graphicPrompt(m,u,'programming','module','',p);
 assert.match(institution,/institucional/);assert.ok(!institution.includes(u.unit));
 assert.notEqual(cover,graphicPrompt({...m,module:'Empresa en el Aula'},u,'cover','unit','',p));
 assert.equal(Object.keys(graphicRoles).length,7);assert.equal(Object.keys(artDirections).length,3);
});
test('Respeta los originales y no inventa autorizaciones ni conceptos',()=>{
 assert.throws(()=>graphicPrompt({...m,identity:'ask'},u,'cover'),/Confirma primero/);
 assert.match(graphicPrompt({...m,identity:'existing'},u,'cover'),/no crear ni sustituir sin autorización/);
 assert.match(graphicPrompt({...m,identity:'partial'},u,'cover'),/únicamente si esta pieza está ausente/);
 assert.throws(()=>graphicPrompt(m,u,'interior'),/concepto concreto/);
 assert.throws(()=>graphicPrompt(m,u,'programming','unit'),/módulo completo/);
 assert.throws(()=>graphicPrompt({...m,family:''},u,'cover'),/Identifica familia/);
 assert.throws(()=>graphicPrompt(m,u,'inexistente'),/inválido/);
});
