import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {composeInfographics,wrapText} from '../editorial/infographic.mjs';
const fixture=JSON.parse(fs.readFileSync(new URL('../examples/manual.json',import.meta.url),'utf8'));
test('SVG 1920×1080 con tarjetas, tabla, pasos y separación de destinatarios',()=>{
 const r=composeInfographics(fixture,{}, {draft:true});
 assert.ok(r.pages.length>=1);
 assert.ok(r.pages.every(p=>p.svg.includes('width="1920" height="1080"')&&p.svg.includes('BORRADOR')));
 assert.ok(r.audit.some(b=>b.kind==='step'));assert.ok(r.audit.some(b=>b.kind==='table-header'));
 for(const b of r.audit)assert.ok(b.x>=64&&b.x+b.width<=1856.001&&b.y>=264&&b.y+b.height<=986.001);
 for(let i=0;i<r.audit.length;i++)for(let j=i+1;j<r.audit.length;j++){
  const a=r.audit[i],b=r.audit[j];if(a.page!==b.page)continue;
  assert.ok(a.x+a.width<=b.x+.001||b.x+b.width<=a.x+.001||a.y+a.height<=b.y+.001||b.y+b.height<=a.y+.001,'bloques solapados');
 }
});
test('Tablas extensas repiten cabeceras; no pierden caracteres',()=>{
 const d={...fixture,sections:[{title:'Comparativa',criteria:[],blocks:[{kind:'table',headers:['Concepto','Detalle'],rows:Array.from({length:35},(_,i)=>['Fila '+i,'Texto largo '.repeat(20)])}]}]};
 const r=composeInfographics(d,{}, {draft:true});
 const p=new Set(r.audit.filter(b=>b.kind==='table-row').map(b=>b.page));
 assert.ok(p.size>1);assert.ok([...p].every(n=>r.audit.some(b=>b.page===n&&b.kind==='table-header')));
 assert.equal(wrapText('x'.repeat(250),350,32).join(''),'x'.repeat(250));
});
test('Escapa texto hostil y exige recursos para edición no marcada',()=>{
 const d={...fixture,sections:[{title:'<script>alert(1)</script>',criteria:[],blocks:[{kind:'paragraph',text:'<img onerror="x"> & ejemplo'}]}]};
 const r=composeInfographics(d,{}, {draft:true});
 assert.ok(!r.pages[0].svg.includes('<script>'));assert.ok(r.pages[0].svg.includes('&lt;script&gt;'));assert.ok(r.pages[0].svg.includes('&amp;'));
 assert.throws(()=>composeInfographics(d),/plantilla horizontal/);
});
test('Reutiliza gráficos locales y advierte referencias ausentes',()=>{
 const d={...fixture,sections:[{title:'Gráfico',criteria:[],blocks:[{kind:'image',asset:'figura.jpg',alt:'Figura',caption:'Ejemplo'}]}]};
 const i={data:'data:image/jpeg;base64,/9j/2Q==',width:100,height:140};
 const images={roles:{wide:i,header:i,footer:i},byName:{'figura.jpg':i}};
 const r=composeInfographics(d,images,{draft:false});
 assert.ok(r.pages[0].svg.includes('data:image/jpeg;base64,'));
 assert.ok(r.audit.some(x=>x.kind==='image'));
 assert.throws(()=>composeInfographics(d,{roles:images.roles}),/Original no disponible/);
 assert.ok(composeInfographics(d,{}, {draft:true}).pages[0].svg.includes('IMAGEN PENDIENTE'));
});
