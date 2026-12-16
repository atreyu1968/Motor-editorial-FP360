import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import fs from 'node:fs';
import {generateDocx} from '../editorial/docx.mjs';
const fixture=JSON.parse(fs.readFileSync(new URL('../examples/manual.json',import.meta.url),'utf8'));
async function unzip(doc=fixture,config={},images={},opts={draft:true}){return JSZip.loadAsync((await generateDocx(doc,config,images,opts)).bytes)}
test('DOCX editable con partes, márgenes y tablas repetibles',async()=>{
 const z=await unzip();const s=await z.file('word/document.xml').async('string');
 assert.ok(z.file('[Content_Types].xml'));assert.ok(z.file('word/styles.xml'));
 assert.match(s,/<w:pgSz w:w="11906" w:h="16838"/);
 assert.match(s,/<w:pgMar w:top="1417" w:right="1134"/);
 assert.match(s,/<w:top w:w="142" w:type="dxa"\/><w:left w:w="170"/);
 assert.match(s,/<w:top w:w="227" w:type="dxa"\/>/);
 assert.match(s,/<w:tblHeader\/>/);assert.match(s,/<w:pageBreakBefore\/>/);
 assert.match(s,/BORRADOR PARA REVISIÓN/);assert.match(s,/<w:titlePg\/>/);
 assert.match(await z.file('word/footer2.xml').async('string'),/w:instr=" PAGE "/);
});
test('Escapa texto XML y rechaza referencias no disponibles',async()=>{
 const d={...fixture,title:'Prueba < & > — 漢字',sections:[{title:'Sección',criteria:[],blocks:[{kind:'paragraph',text:'<script> & "texto"'}]}]};
 const z=await unzip(d);const s=await z.file('word/document.xml').async('string');
 assert.match(s,/&lt;script&gt; &amp; &quot;texto&quot;/);assert.match(s,/漢字/);
 assert.ok(!s.includes('<script>'));await assert.rejects(()=>generateDocx(d));
 const bad={...d,sections:[{title:'Tabla',criteria:[],blocks:[{kind:'table',headers:Array(8).fill('X'),rows:[Array(8).fill('x')]}]}]};
 await assert.rejects(()=>generateDocx(bad,{margin:35,cell:8},{},{draft:true}),/estrecha/);
});
test('Recursos gráficos con relaciones independientes y anclaje de página',async()=>{
 // Datos JPEG mínimos para probar el empaquetado; no son una prueba de decodificación.
 const i={data:'data:image/jpeg;base64,/9j/2Q==',width:100,height:140};
 const z=await unzip(fixture,{}, {roles:{cover:i,header:i,footer:i}},{draft:false});
 const h=await z.file('word/header1.xml').async('string');
 assert.match(h,/wp:anchor/);assert.match(h,/cx="7560000" cy="10692000"/);
 assert.ok(z.file('word/_rels/header1.xml.rels'));assert.ok(z.file('word/media/graphic1.jpg'));
 assert.ok(z.file('word/_rels/header2.xml.rels'));assert.ok(z.file('word/_rels/footer2.xml.rels'));
});

test('Portada y franjas Word ancladas a la página y no a los márgenes de texto',async()=>{
 const img={data:'data:image/jpeg;base64,/9j/2Q==',width:100,height:140};
 const z=await unzip(fixture,{margin:35,vertical:40},{roles:{cover:img,header:img,footer:img}},{draft:false,reviewedProgramming:true});
 const cases=[['header1.xml',10692000,0],['header2.xml',540000,0],['footer2.xml',432000,10260000]];
 for(const [name,cy,y] of cases){
  const xml=await z.file('word/'+name).async('string');
  assert.ok(xml.includes('<wp:positionH relativeFrom="page"><wp:posOffset>0</wp:posOffset></wp:positionH>'));
  assert.ok(xml.includes('<wp:positionV relativeFrom="page"><wp:posOffset>'+y+'</wp:posOffset></wp:positionV>'));
  assert.ok(xml.includes('<wp:extent cx="7560000" cy="'+cy+'"/>'));
  assert.match(xml,/<a:srcRect /);
 }
 assert.match(await z.file('word/document.xml').async('string'),/REVISADA POR DOCENTE/);
});
