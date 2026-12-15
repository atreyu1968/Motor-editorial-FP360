import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import JSZip from 'jszip';
import {validatePractice,parsePractice,rules,buildHtml,generatePractice} from '../editorial/practice.mjs';
const d=JSON.parse(fs.readFileSync(new URL('../examples/practice.json',import.meta.url),'utf8'));
test('Valida preguntas y tolerancias; rechaza duplicados, CE falsos y datos no válidos',()=>{
 assert.equal(parsePractice(JSON.stringify(d)).questions.length,2);
 for(const q of [{...d.questions[0],correct:5},{...d.questions[0],options:['A','a']},{...d.questions[1],tolerance:-1},{...d.questions[0],criteria:['no-declarado']}])assert.throws(()=>validatePractice({...d,questions:[q]}));
});
test('Corrección determinista, formato decimal y estado acotado SCORM',()=>{
 const r=rules();assert.equal(r.score(d.questions,[1,'107,00']).percent,100);
 assert.equal(r.score(d.questions,[0,'106.9']).percent,0);assert.equal(r.number('1.000,00'),null);
 assert.equal(r.number('Infinity'),null);assert.equal(r.number(''),null);
 assert.throws(()=>r.validateState({v:1,p:'other',a:[1,'107'],done:false},d.questions,'p1'));
 assert.throws(()=>r.validateState({v:1,p:'p1',a:[null,'107'],done:true},d.questions,'p1'));
 const q=Array.from({length:30},(_,i)=>({...d.questions[1],id:'q'+i}));
 const state=r.validateState({v:1,p:'p'.repeat(100),a:q.map(()=> '0.'+'1'.repeat(38)),done:false},q,'p'.repeat(100));
 assert.ok(JSON.stringify(state).length<=4096);
});
test('HTML autónomo con copia verificada y script compilable; escapa textos',()=>{
 const x={...d,title:'<script> & prueba',intro:'</script><img src=x>'};
 const h=buildHtml(x,'p1',{}, {draft:true});
 assert.ok(h.includes('BORRADOR'));assert.ok(h.includes('Verificar archivo descargado'));assert.ok(!h.includes('</script><img'));
 const script=h.match(/<script>([\s\S]*?)<\/script>/)[1];new vm.Script(script);
 assert.throws(()=>buildHtml(d,'p1'),/cabecera/);
});
test('Paquete SCORM 1.2 con manifiesto y actividad, sin dependencias externas',async()=>{
 const r=await generatePractice(d,'p1',{}, {draft:true,scorm:true});const z=await JSZip.loadAsync(r.bytes);
 const manifest=await z.file('imsmanifest.xml').async('string'),html=await z.file('index.html').async('string');
 assert.match(manifest,/1\.2/);assert.match(manifest,/adlcp:scormtype="sco"/);assert.match(manifest,/href="index.html"/);
 assert.ok(html.includes('LMSInitialize'));assert.ok(html.includes('LMSFinish'));assert.ok(html.includes('4096'));assert.ok(html.includes('cmi.core.score.raw'));
 assert.equal(Object.keys(z.files).length,2);
});
