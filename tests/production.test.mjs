import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {normalizeProduction,inspectProduction,packageTasks,buildProductionZip} from '../editorial/production.mjs';
const mk=()=>{
 const m={id:'m',module:'M',sources:'Fuente contrastada',approved:true,identity:'existing',assetInventory:'Activos v1'};
 const doc=type=>({module:'M',unit:'U',type,title:type,criteria:[{id:'a',text:'CE literal'}],sections:[{criteria:['a'],blocks:[]}]});
 const u={id:'u',unit:'U',ra:'RA literal',ce:'CE literal',contents:'Contenido',selected:['manual','slides'],editorialDocs:['manual','guide','presentation'].map(type=>({id:type,created:'2026-01-01',doc:doc(type)})),production:normalizeProduction(undefined)};
 u.production.choices={manual:'manual',guide:'guide',presentation:'presentation'};
 return {m,u};
};
const validate=x=>x;
async function approve(m,u){
 let r=await inspectProduction(m,u,validate);u.production.contextReview=r.base;
 for(const t of r.tasks){r=await inspectProduction(m,u,validate);const current=r.tasks.find(x=>x.id===t.id);assert.ok(current.ready);u.production.reviews[t.id]=current.stamp}
 return inspectProduction(m,u,validate);
}
test('Dependencias, aprobación vinculada al contenido y cambios de contexto',async()=>{
 const {m,u}=mk();let r=await inspectProduction(m,u,validate);assert.equal(r.complete,false);
 u.production.contextReview=r.base;r=await inspectProduction(m,u,validate);assert.ok(r.tasks.find(t=>t.id==='manual').ready);assert.equal(r.tasks.find(t=>t.id==='presentation').ready,false);
 r=await approve(m,u);assert.equal(r.complete,true);
 u.editorialDocs[0].doc.title='Cambio';r=await inspectProduction(m,u,validate);assert.equal(r.complete,false);assert.equal(r.tasks.find(t=>t.id==='manual').approved,false);assert.equal(r.tasks.find(t=>t.id==='presentation').approved,false);
 r=await approve(m,u);m.assetInventory='Activos v2';r=await inspectProduction(m,u,validate);assert.equal(r.contextApproved,false);assert.equal(r.complete,false);
});
test('Versiones ausentes y CE no respaldados bloquean revisión',async()=>{
 const {m,u}=mk();u.production.choices.manual='no-existe';let r=await inspectProduction(m,u,validate);assert.equal(r.tasks[0].record,null);
 u.production.choices.manual='manual';u.editorialDocs[0].doc.criteria[0].text='Otro CE';r=await inspectProduction(m,u,validate);assert.match(r.tasks[0].error,/CE literales/);
});
test('ZIP separados, rutas restringidas y manifiesto sin registros privados',async()=>{
 const {m,u}=mk(),r=await approve(m,u);assert.deepEqual(packageTasks(r,'alumnado').map(t=>t.id),['manual','presentation']);assert.deepEqual(packageTasks(r,'profesorado').map(t=>t.id),['guide']);
 const z=await buildProductionZip(r,'alumnado',async t=>[{name:t.id+'/documento.pdf',data:'fixture'}]);
 const files=await JSZip.loadAsync(z.bytes);assert.ok(files.file('manual/documento.pdf'));assert.ok(!files.file('guide/documento.pdf'));
 assert.equal(JSON.parse(await files.file('MANIFIESTO.json').async('string')).entries.length,2);
 await assert.rejects(()=>buildProductionZip(r,'alumnado',async t=>[{name:t.id+'/maestro_RESERVADO.json',data:'x'}]),/reservado/);
 await assert.rejects(()=>buildProductionZip(r,'alumnado',async t=>[{name:t.id+'/../x',data:'x'}]),/Ruta/);
});
test('No permite paquetes parciales o contexto sin revisar',async()=>{const {m,u}=mk();const r=await inspectProduction(m,u,validate);assert.throws(()=>packageTasks(r,'alumnado'),/incompleta/);assert.throws(()=>normalizeProduction({choices:{fake:'x'}}));});
