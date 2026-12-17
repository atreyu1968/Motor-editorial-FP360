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
 assert.equal(r.number('Infinity'),null);assert.equal(r.number('0,111'),null);assert.equal(r.number(''),null);
 assert.throws(()=>r.validateState({v:1,p:'other',a:[1,'107'],done:false},d.questions,'p1'));
 assert.throws(()=>r.validateState({v:1,p:'p1',a:[null,'107'],done:true},d.questions,'p1'));
 const q=Array.from({length:30},(_,i)=>({...d.questions[1],id:'q'+i}));
 const state=r.validateState({v:1,p:'p'.repeat(100),a:q.map(()=> '999999999999,99'),done:false},q,'p'.repeat(100));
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

function harness({scorm=true,remote={},local={},failSet='',failCommit=false}={}){
 const nodes=new Map(),storage=new Map(Object.entries(local)),writes=[],downloads=[],events={};
 class E{
  constructor(tag='div'){this.tag=tag;this.children=[];this.handlers={};this.files=[];this.value='';this.disabled=false;this.classList={toggle(){}}}
  append(...a){this.children.push(...a)} replaceChildren(){this.children=[]} remove(){}
  setAttribute(){} addEventListener(k,f){this.handlers[k]=f}
  click(){return this.onclick?.()}
  querySelectorAll(){const out=[];const walk=e=>{if(e instanceof E){if(['button','input'].includes(e.tag))out.push(e);e.children.forEach(walk)}};walk(this);return out}
 }
 const $=id=>{if(!nodes.has(id))nodes.set(id,new E());return nodes.get(id)};
 const data={'cmi.core.student_id':'student-1','cmi.core.lesson_status':'not attempted','cmi.suspend_data':'',...remote};
 const API={LMSInitialize:()=> 'true',LMSGetValue:k=>data[k]??'',LMSGetLastError:()=> '0',
  LMSSetValue:(k,v)=>{writes.push([k,v]);if(k===failSet)return 'false';data[k]=v;return 'true'},
  LMSCommit:()=>failCommit?'false':'true',LMSFinish:()=>{writes.push(['finish','']);return 'true'}};
 const window={addEventListener:(k,f)=>events[k]=f};window.parent=window;if(scorm)window.API=API;
 const document={getElementById:$,createElement:t=>new E(t),createTextNode:t=>t,body:new E('body')};
 const context={window,document,localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)},confirm:()=>true,Blob,
  URL:{createObjectURL:b=>{downloads.push(b);return 'blob:test'},revokeObjectURL(){}},setTimeout:()=>0};
 const h=buildHtml(d,'p1',{}, {draft:true,scorm});vm.runInNewContext(h.match(/<script>([\s\S]*?)<\/script>/)[1],context);
 function inputs(){return $('questions').querySelectorAll().filter(e=>e.tag==='input')}
 function answer(){const a=inputs();a[1].handlers.change();a[3].value='107';a[3].handlers.input()}
 async function copy(){ $('download').onclick();return downloads.at(-1).text() }
 async function verify(raw){$('verifyFile').files=[{size:raw.length,text:async()=>raw}];await $('verifyFile').onchange()}
 return {$,data,writes,events,answer,copy,verify,inputs,storage};
}
test('Ciclo SCORM: respuestas, copia obsoleta, finalización, copia final y cierre',async()=>{
 const h=harness();assert.equal(h.$('close').disabled,true);
 const initial=await h.copy();h.answer();await h.verify(initial);assert.equal(h.$('close').disabled,true);
 const raw=await h.copy();await h.verify(raw);assert.equal(h.$('complete').disabled,false);
 h.$('complete').onclick();assert.equal(h.data['cmi.core.score.raw'],'100');
 assert.equal(h.data['cmi.core.lesson_status'],'completed');assert.equal(h.$('close').disabled,true);
 await h.verify(await h.copy());assert.equal(h.$('close').disabled,false);
 h.$('close').onclick();assert.ok(h.writes.some(x=>x[0]==='finish'));assert.equal(h.$('close').disabled,true);
});
test('SCORM dañado no sobrescribe; intento completado no reabre edición',()=>{
 const bad=harness({remote:{'cmi.suspend_data':'{bad'}});assert.equal(bad.writes.length,0);assert.equal(bad.$('close').disabled,true);
 const finished=harness({remote:{'cmi.core.lesson_status':'completed','cmi.suspend_data':JSON.stringify({v:1,p:'p1',a:[1,'107'],done:true})}});
 assert.ok(finished.inputs().every(e=>e.disabled));assert.equal(finished.$('complete').disabled,true);
});
test('HTML local: recupera copia, comprueba cambio e impide cierre sin verificar',async()=>{
 const h=harness({scorm:false});h.answer();const raw=await h.copy();
 const restored=harness({scorm:false});restored.$('restoreFile').files=[{size:raw.length,text:async()=>raw}];await restored.$('restoreFile').onchange();
 assert.match(restored.$('score').textContent,/100 %/);assert.equal(restored.$('close').disabled,true);
 await restored.verify(raw);assert.equal(restored.$('close').disabled,false);
});
test('Fallo al registrar nota: conserva copia de evidencia y bloquea salida normal',async()=>{
 const h=harness({failSet:'cmi.core.score.raw'});h.answer();await h.verify(await h.copy());h.$('complete').onclick();
 assert.equal(h.$('download').disabled,false);assert.equal(h.$('close').disabled,true);assert.match(h.$('status').textContent,/no confirmada/);
});
