import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import fs from 'node:fs';
import {generatePptx,wrapText} from '../editorial/pptx.mjs';
const fixture=JSON.parse(fs.readFileSync(new URL('../examples/manual.json',import.meta.url),'utf8'));
test('PPTX editable 16:9 con notas y bloques geométricos',async()=>{
 const r=await generatePptx(fixture,{}, {},{draft:true});
 assert.ok(r.slides>=5);
 assert.ok(r.audit.every(b=>b.x>=.599&&b.y>=1.649&&b.x+b.w<=12.735&&b.y+b.h<=6.851));
 const z=await JSZip.loadAsync(r.bytes);
 assert.ok(z.file('ppt/presentation.xml'));
 assert.match(await z.file('ppt/presentation.xml').async('string'),/cx="12192000" cy="6858000"/);
 assert.match(await z.file('ppt/slides/slide1.xml').async('string'),/BORRADOR/);
 assert.ok(z.file('ppt/notesSlides/notesSlide2.xml'));
 assert.match(await z.file('ppt/slides/slide2.xml').async('string'),/documento ficticio/);
});
test('Tablas extensas repiten cabeceras; texto largo no pierde caracteres',async()=>{
 const d={...fixture,sections:[{title:'Tabla multipágina',criteria:[],blocks:[{kind:'table',headers:['Concepto','Importe'],rows:Array.from({length:45},(_,i)=>['Fila '+i,'Texto largo '.repeat(30)])}]}]};
 const r=await generatePptx(d,{}, {},{draft:true});
 const pages=new Set(r.audit.filter(b=>b.kind==='table-row').map(b=>b.slide));
 assert.ok(pages.size>1);
 assert.ok([...pages].every(p=>r.audit.some(b=>b.slide===p&&b.kind==='table-header')));
 assert.equal(wrapText('x'.repeat(250),3,20).join(''),'x'.repeat(250));
});
test('Impide exportar sin identidad y limita cabeceras excesivas',async()=>{
 await assert.rejects(()=>generatePptx(fixture),/plantilla horizontal/);
 const d={...fixture,sections:[{title:'Texto '.repeat(100),criteria:[],blocks:[{kind:'paragraph',text:'Hola'}]}]};
 await assert.rejects(()=>generatePptx(d,{}, {},{draft:true}),/Título de sección/);
});

test('Presentación con originales gráficos: recorte cover compatible con PptxGenJS 4',async()=>{
 const img={data:'data:image/jpeg;base64,/9j/2Q==',width:960,height:100};
 const result=await generatePptx(fixture,{}, {roles:{wide:{...img,height:540},header:img,footer:img}},{draft:false});
 const z=await JSZip.loadAsync(result.bytes);
 const s=await z.file('ppt/slides/slide2.xml').async('string');
 assert.match(s,/<p:pic>/);
 assert.ok(Object.keys(z.files).some(p=>p.startsWith('ppt/media/')&&p.endsWith('.jpeg')||p.startsWith('ppt/media/')&&p.endsWith('.jpg')));
 assert.ok(!s.includes('BORRADOR'));
});
