import test from 'node:test';
import assert from 'node:assert/strict';
import {generatePdf,layoutOptions} from '../editorial/pdf.mjs';
import fs from 'node:fs';
const fixture=JSON.parse(fs.readFileSync(new URL('../examples/manual.json',import.meta.url),'utf8'));
test('PDF real con cabecera, pie y área de contenido',()=>{
 const r=generatePdf(fixture,{}, {},{draft:true});
 assert.equal(Buffer.from(r.bytes).subarray(0,5).toString(),'%PDF-');
 assert.ok(r.pages>=2);
 assert.ok(r.audit.every(b=>b.x>=20&&b.x+b.width<=190.001&&b.y>=25&&b.y+b.height<=272.001));
});
test('Tablas extensas repiten cabecera y dividen filas, recuadros se paginan',()=>{
 const doc={...fixture,sections:[{title:'Caso de paginación',criteria:[],blocks:[
 {kind:'table',headers:['Concepto','Detalle'],rows:Array.from({length:110},(_,i)=>['Fila '+i,'Texto largo '.repeat(30)])},
 {kind:'callout',title:'Importante',text:'Contenido de revisión '.repeat(450)},
 {kind:'paragraph',text:'Texto '.repeat(1800)}
 ]}]};
 const r=generatePdf(doc,{cell:8,cellV:8,boxPad:10,font:16},{},{draft:true});
 assert.ok(r.pages>10);
 const tablePages=new Set(r.audit.filter(b=>b.kind==='table-row').map(b=>b.page));
 assert.ok([...tablePages].every(p=>r.audit.some(b=>b.page===p&&b.kind==='table-header')));
 assert.ok(r.audit.filter(b=>b.kind==='callout').length>1);
 assert.ok(r.audit.every(b=>b.y+b.height<=r.layout.bottom+0.001));
});
test('Bloquea edición sin activos y símbolos incompatibles; respeta mínimos',()=>{
 assert.throws(()=>generatePdf(fixture));
 const bad={...fixture,title:'Fórmula ∑'};
 assert.throws(()=>generatePdf(bad,{}, {},{draft:true}),/WinAnsi/);
 assert.equal(layoutOptions({cell:0,cellV:0,boxPad:0}).cell,3);
 assert.equal(layoutOptions({cell:0,cellV:0,boxPad:0}).box,4);
});
