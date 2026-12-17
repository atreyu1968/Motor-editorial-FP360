import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import JSZip from 'jszip';
import {moodleXmlBank} from '../editorial/exam.mjs';
import {validatePractice,generatePractice,generateH5pPractice,splitLearningScorm,scormStateBound} from '../editorial/practice.mjs';
const practice=JSON.parse(await fs.readFile(new URL('../examples/practice.json',import.meta.url),'utf8'));
const bank=JSON.parse(await fs.readFile(new URL('../examples/exam-bank.json',import.meta.url),'utf8'));
test('Moodle XML conserva RA/CE, fracciones negativas y datos reservados, sin modificar maestros',()=>{
 const original=JSON.stringify(bank),r=moodleXmlBank(bank,'b1',{acknowledge:true});
 assert.equal(r.count,bank.questions.length);
 assert.equal(JSON.stringify(bank),original);
 assert.match(r.xml,/^<\?xml version="1.0" encoding="UTF-8"\?>/);
 assert.equal((r.xml.match(/<question type="multichoice">/g)||[]).length,bank.questions.length);
 assert.ok(r.xml.includes('fraction="'+(-bank.policy.penalty*100)+'"'));
 for(const c of bank.criteria)assert.ok(r.xml.includes('/'+c.ra+'/'+c.id));
 assert.ok(r.notes.some(n=>n.includes('retroalimentación diferida')));
});
test('Moodle XML: siete modalidades con diferencias explícitas y escapado',()=>{
 const ce=bank.criteria[0].id,q=(id,kind,fields)=>({id,ce,kind,prompt:'Enunciado '+id+' < &',...fields});
 const d={...bank,criteria:[{...bank.criteria[0],perAttempt:7}],policy:{...bank.policy,attempts:1,penalty:.27},questions:[
 q('a','choice',{options:['A','B'],correct:0}),q('b','boolean',{options:['Verdadero','Falso'],correct:1}),
 q('c','multi',{options:['A','B','C'],correct:[0,1]}),q('d','number',{answer:84,tolerance:.01,unit:'EUR'}),
 q('e','order',{options:['A','B','C'],correct:[2,0,1]}),q('f','matching',{left:['Factura','Pedido'],right:['A','B'],correct:[0,1]}),
 q('g','short',{accepted:['572','Cuenta 572']})]};
 assert.throws(()=>moodleXmlBank(d,'v1'),/aceptar/);
 const r=moodleXmlBank(d,'v1',{acknowledge:true});
 assert.equal(r.count,7);assert.equal(new Set(r.issues.map(x=>x.id)).size,7);
 assert.match(r.xml,/type="numerical"/);assert.match(r.xml,/<tolerance>0.01<\/tolerance>/);
 assert.match(r.xml,/type="shortanswer"/);assert.match(r.xml,/type="matching"/);assert.match(r.xml,/&lt; &amp;/);
 assert.ok(!r.xml.includes('Enunciado a < &'));
 assert.ok(r.issues.some(x=>x.reason.includes('27')||x.reason.includes('escala')));
});
test('SCORM largo: 200 actividades, todos los ID, estados acotados, ZIP multisCO',async()=>{
 const q=practice.questions[1],d={...practice,questions:Array.from({length:200},(_,i)=>({...q,id:'q'+i,prompt:'Actividad '+i}))};
 validatePractice(d);
 const blocks=splitLearningScorm(d,'master1');
 assert.ok(blocks.length>1);
 assert.deepEqual(blocks.flatMap(b=>b.doc.questions.map(q=>q.id)),d.questions.map(q=>q.id));
 assert.equal(new Set(blocks.map(b=>b.id)).size,blocks.length);
 for(const b of blocks){assert.ok(b.doc.questions.length<=30);assert.ok(scormStateBound(b.doc.questions,b.id)<=4096);}
 const out=await generatePractice(d,'master1',{}, {draft:true,scorm:true}),zip=await JSZip.loadAsync(out.bytes);
 assert.equal(out.blocks,blocks.length);
 const manifest=await zip.file('imsmanifest.xml').async('string');
 assert.equal((manifest.match(/adlcp:scormtype="sco"/g)||[]).length,blocks.length);
 for(const b of blocks){const h=await zip.file(b.path).async('string');new vm.Script(h.match(/<script>([\s\S]*?)<\/script>/)[1]);}
 assert.throws(()=>validatePractice({...d,questions:[...d.questions,{...q,id:'extra'}]}),/200/);
});
test('H5P: usa solo manifiesto de referencia, no arrastra código ni preguntas antiguas',async()=>{
 const ref=new JSZip();ref.file('h5p.json',JSON.stringify({mainLibrary:'H5P.SingleChoiceSet',preloadedDependencies:[{machineName:'H5P.SingleChoiceSet',majorVersion:1,minorVersion:11}],embedTypes:['iframe']}));
 ref.file('content/content.json',JSON.stringify({choices:[{question:'ANTIGUO'}]}));ref.file('H5P.SingleChoiceSet-1.11/extra.js','NO_COPIAR');
 const bytes=await ref.generateAsync({type:'arraybuffer'});
 await assert.rejects(()=>generateH5pPractice(practice,bytes),/Confirma/);
 const h=await generateH5pPractice(practice,bytes,{acknowledge:true});
 assert.equal(h.count,1);assert.equal(h.excluded.length,1);
 const z=await JSZip.loadAsync(h.bytes);
 assert.deepEqual(Object.keys(z.files).filter(x=>!z.files[x].dir).sort(),['content/content.json','h5p.json']);
 const content=JSON.parse(await z.file('content/content.json').async('string'));
 assert.equal(content.choices.length,1);assert.ok(content.choices[0].answers[0].includes(practice.questions[0].options[practice.questions[0].correct]));
 assert.ok(!JSON.stringify(content).includes('ANTIGUO'));assert.equal(content.behaviour.enableRetry,true);
});


test('H5P Question Set mixto: decisiones, decimales equivalentes y simulación descompuesta sin perder el maestro',async()=>{
 const ref=new JSZip();ref.file('h5p.json',JSON.stringify({mainLibrary:'H5P.QuestionSet',preloadedDependencies:[{machineName:'H5P.QuestionSet',majorVersion:1,minorVersion:21},{machineName:'H5P.MultiChoice',majorVersion:1,minorVersion:16},{machineName:'H5P.Blanks',majorVersion:1,minorVersion:14}]}));
 const bytes=await ref.generateAsync({type:'arraybuffer'});
 const number={...practice.questions[1],id:'exact',answer:84.5,tolerance:0};
 const simulation={id:'sim',kind:'simulation',prompt:'Comprueba la factura',criteria:number.criteria,hint:'Revisa los datos',feedback:'Explicación',fields:[{kind:'choice',label:'Cuenta',options:['600','572'],correct:0},{label:'Importe',answer:84,tolerance:0,unit:'EUR'}]};
 const d={...practice,questions:[practice.questions[0],number,simulation,{...number,id:'tol',tolerance:.01}]},before=JSON.stringify(d);
 await assert.rejects(()=>generateH5pPractice(d,bytes),/Confirma/);
 const out=await generateH5pPractice(d,bytes,{acknowledge:true});
 assert.equal(out.count,3);assert.equal(out.questionCount,4);assert.deepEqual(out.excluded.map(x=>x.id),['tol']);
 assert.equal(JSON.stringify(d),before);
 const zip=await JSZip.loadAsync(out.bytes),c=JSON.parse(await zip.file('content/content.json').async('string'));
 assert.equal(c.questions.length,4);assert.equal(new Set(c.questions.map(q=>q.subContentId)).size,4);
 assert.equal(c.questions[0].library,'H5P.MultiChoice 1.16');
 assert.equal(c.questions[1].library,'H5P.Blanks 1.14');
 assert.match(c.questions[1].params.questions[0],/84\.5\/84,5\/84\.50\/84,50/);
 assert.match(c.questions[3].params.questions[0],/84\/84\.0\/84,0\/84\.00\/84,00/);
 assert.equal(c.override.retryButton,'on');
 assert.equal(c.override.showSolutionButton,'on');
 assert.ok(out.issues.some(x=>x.includes('no son simuladores completos')));
 const incompatible=new JSZip();incompatible.file('h5p.json',JSON.stringify({mainLibrary:'H5P.QuestionSet',preloadedDependencies:[{machineName:'H5P.QuestionSet',majorVersion:1,minorVersion:20}]}));
 const bad=await incompatible.generateAsync({type:'arraybuffer'});await assert.rejects(()=>generateH5pPractice(d,bad,{acknowledge:true}),/1.21/); 
});
