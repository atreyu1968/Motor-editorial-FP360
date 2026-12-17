import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {notebookPrompt,notebookSourceSnapshot,normalizeNotebookResources,inspectNotebookResources,notebookResourceHtml,notebookFormats,normalizeMediaAsset,normalizeMediaInventory,buildProductionZip} from '../editorial/production.mjs';
const m={family:'Administración y Gestión',cycle:'CFGB Servicios Administrativos',module:'Técnicas administrativas básicas'};
const u={unit:'La factura'};
const stamp='a'.repeat(64),task=(id,audience='alumnado',approved=true)=>({id,audience,approved,stamp,source:'editorial',record:{id:'version-'+id,doc:{title:'Material '+id,audience}}});
const report={base:'b'.repeat(64),tasks:[task('manual'),task('infographic'),task('presentation','alumnado',false),task('solutions','profesorado'),task('exam','profesorado'),task('portfolio','both'),task('guide','profesorado')]};
test('Solo fuentes didácticas seleccionadas y aprobadas, nunca maestros evaluables',async()=>{
 const s=await notebookSourceSnapshot(report);assert.deepEqual(s.sources.map(x=>x.task),['manual','infographic']);
 for(const kind of Object.keys(notebookFormats)){
  const r=await notebookPrompt(m,u,report,kind,'IGIC');
  assert.match(r.prompt,/La factura/);assert.match(r.prompt,/juvenil, divertido y colorido/);
  assert.match(r.prompt,/IGIC/);assert.ok(!r.prompt.includes('version-exam'));assert.ok(!r.prompt.includes('version-solutions'));assert.ok(!r.prompt.includes('version-presentation'));
 }
 await assert.rejects(()=>notebookPrompt(m,u,{...report,tasks:[]},'video'),/Revisa y selecciona primero/);
});
test('Enlace pendiente, revisión vinculada a las fuentes y exclusión tras cambios',async()=>{
 const s=await notebookSourceSnapshot(report);
 const a={id:'video1',kind:'video',title:'Factura <ejemplo>',url:'https://example.org/video',purpose:'Repaso',basis:s.basis,sources:s.sources,createdAt:'2026-12-17T00:00:00Z',reviewedAt:''};
 assert.equal((await inspectNotebookResources({...u,notebookResources:[a]},report))[0].approved,false);
 const approved={...a,reviewedAt:'2026-12-17T00:01:00Z'};
 const live=await inspectNotebookResources({...u,notebookResources:[approved]},report);
 assert.equal(live[0].approved,true);assert.match(notebookResourceHtml(live),/Factura &lt;ejemplo&gt;/);
 const stale=await inspectNotebookResources({...u,notebookResources:[approved]},{...report,tasks:[task('manual')]});
 assert.equal(stale[0].approved,false);assert.ok(!notebookResourceHtml(stale).includes('example.org'));
 assert.throws(()=>normalizeNotebookResources([{...a,url:'javascript:alert(1)'}]),/HTTPS/);
 assert.throws(()=>normalizeNotebookResources([{...a,url:'https://user:secret@example.org/'}]),/credenciales/);
 assert.throws(()=>normalizeNotebookResources([{...a,sources:[{task:'exam',version:'exam1',stamp}]}]),/Fuentes/);
});

test('Archivos locales: aprobación depende del original exacto, y la exportación conserva sus bytes',async()=>{
 const data=new Uint8Array([0x49,0x44,0x33,4,0,0,0,0,0,0]);
 const sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),b=>b.toString(16).padStart(2,'0')).join('');
 const media=normalizeMediaAsset({name:'av-audio1.mp3',sha256,size:data.length});
 const s=await notebookSourceSnapshot(report);
 const a={id:'audio1',kind:'audio',title:'Audio de repaso',url:'',media,purpose:'Repaso',basis:s.basis,sources:s.sources,createdAt:'2026-12-17T00:00:00Z',reviewedAt:'2026-12-17T00:01:00Z'};
 const live=await inspectNotebookResources({...u,notebookResources:[a]},report,[media]);
 assert.equal(live[0].approved,true);
 assert.match(notebookResourceHtml(live),/<audio controls/);
 assert.match(notebookResourceHtml(live),/src="av-audio1.mp3"/);
 assert.equal((await inspectNotebookResources({...u,notebookResources:[a]},report,[]))[0].approved,false);
 assert.equal((await inspectNotebookResources({...u,notebookResources:[a]},report,[{...media,sha256:'f'.repeat(64)}]))[0].approved,false);
 assert.throws(()=>normalizeNotebookResources([{...a,url:'https://example.org/audio'}]),/no ambos/);
 assert.throws(()=>normalizeNotebookResources([{...a,kind:'video'}]),/incompatible/);
 assert.throws(()=>normalizeMediaAsset({...media,name:'../audio.mp3'}),/inválido/);
 assert.throws(()=>normalizeMediaInventory([media,media]),/duplicado/);
 const packaged={...report,tasks:report.tasks.filter(t=>t.id==='manual'),complete:true,audit:{errors:0},notebookResources:live};
 const generate=async()=>[{name:'manual/documento.pdf',data:'material de prueba'}];
 const out=await buildProductionZip(packaged,'alumnado',generate,async()=>data);
 const z=await JSZip.loadAsync(out.bytes);
 assert.deepEqual(await z.file('audiovisuales/av-audio1.mp3').async('uint8array'),data);
 assert.match(await z.file('audiovisuales/recursos.html').async('string'),/<audio controls/);
 assert.equal(out.entries.find(e=>e.file.endsWith('.mp3')).sha256,sha256);
 await assert.rejects(()=>buildProductionZip(packaged,'alumnado',generate,async()=>new Uint8Array(data.length)),/modificado/);
 await assert.rejects(()=>buildProductionZip(packaged,'alumnado',generate),/recuperar/);
});
