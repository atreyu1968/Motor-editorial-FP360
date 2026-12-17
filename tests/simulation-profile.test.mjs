import test from 'node:test';
import assert from 'node:assert/strict';
import {simulationProfiles,simulationDirection} from '../editorial/visual.mjs';
test('Perfiles de simulación de todas las familias, con prioridad ADG y extensión abierta',()=>{
 assert.equal(Object.keys(simulationProfiles).length,26);
 const u={unit:'Unidad de prueba'};
 const adg=simulationDirection({family:'Administracion y Gestion',module:'Técnica Contable'},u);
 assert.match(adg,/IGIC/);assert.match(adg,/diario/);assert.match(adg,/Técnica Contable/);
 for(const family of ['Agraria','Transporte y Mantenimiento de Vehículos','Edificación y Obra Civil','Imagen Personal','Informática y Comunicaciones','Electricidad y Electrónica']){
  const text=simulationDirection({family,module:'Módulo ficticio'},u);
  assert.match(text,/RA\/CE/);assert.ok(text.includes(simulationProfiles[family]));assert.ok(!text.includes(simulationProfiles['Administración y Gestión']));
 }
 assert.match(simulationDirection({family:'Familia nueva'},u),/fuentes curriculares/);
});
