import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as FP360VISUAL from '../editorial/visual.mjs';
import {normalizeBook} from '../editorial/gradebook.mjs';
import {normalizeProduction,normalizeAuditRules,normalizeApiLedger,normalizeEdition} from '../editorial/production.mjs';
const html=fs.readFileSync(new URL('../frontend/index.html',import.meta.url),'utf8');
const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
test('JavaScript compila',()=>{new vm.Script(script)});
test('Motor de composición y aislamiento',()=>{
 const cut=script.indexOf('for(const f of [...mFields,...uFields]){$(f).addEventListener');
 assert.ok(cut>0);
 const c=vm.createContext({TextEncoder,window:{FP360VISUAL,FP360GRADE:{normalizeBook},FP360PRODUCTION:{normalizeProduction,normalizeAuditRules,normalizeApiLedger,normalizeEdition}},localStorage:{getItem:()=>null},document:{getElementById:()=>({})}});
 vm.runInContext(script.slice(0,cut),c);
 const run=s=>vm.runInContext(s,c);
 assert.equal(run("provider()"),"ChatGPT");
 assert.ok(run("promptFor('manual').includes('ADAPTACIÓN DE PLATAFORMA FP360')"));
 run("M().module='Módulo A'; U().unit='Unidad A'; U().provider='Gemini'; M().assets='portada-A.png'");
 assert.ok(run("promptFor('manual').includes('portada-A.png')"));
 assert.ok(run("promptFor('manual').includes('Plataforma: Gemini')"));
 run("U().edits.manual=promptFor('manual'); U().provider='DeepSeek'");
 assert.ok(run("promptFor('manual').includes('Plataforma: DeepSeek')"));
 assert.ok(!run("promptFor('manual').includes('Plataforma: Gemini')"));
 run("const old=M(); const other=makeModule({module:'Módulo B'}); state.modules.push(other); state.mid=other.id;state.uid=other.units[0].id");
 assert.ok(!run("promptFor('manual').includes('portada-A.png')"));
 assert.equal(run("provider()"),"ChatGPT");
 run("state.mid=old.id; state.uid=old.units[0].id; state=normalize(JSON.parse(JSON.stringify(state)))");
 assert.equal(run("provider()"),"DeepSeek");
 assert.ok(run("M().assets==='portada-A.png'"));
 run("U().provider='Claude';state=normalize(JSON.parse(JSON.stringify(state)))");assert.equal(run("provider()"),"Claude");assert.ok(run("promptFor('manual').includes('Plataforma: Claude')"));
 for(const provider of ['Qwen','Kimi']){run("U().provider="+JSON.stringify(provider)+";state=normalize(JSON.parse(JSON.stringify(state)))");assert.equal(run("provider()"),provider);assert.ok(run("promptFor('manual')").includes('Plataforma: '+provider));}
});

test('Inventario activo y revocación de aprobación',()=>{
 const cut=script.indexOf('for(const f of [...mFields,...uFields]){$(f).addEventListener');
 const c=vm.createContext({TextEncoder,window:{FP360VISUAL,FP360GRADE:{normalizeBook},FP360PRODUCTION:{normalizeProduction,normalizeAuditRules,normalizeApiLedger,normalizeEdition}},localStorage:{getItem:()=>null},document:{getElementById:()=>({})}});
 vm.runInContext(script.slice(0,cut),c);const run=s=>vm.runInContext(s,c);
 run("M().approved=true; const a={role:'cover',name:'portada.png',version:2,sha256:'abc',active:true}; const old={...a,name:'antigua.png',active:false};");
 assert.ok(run("acceptAssetInventory(M(),[a,old])"));assert.equal(run("M().approved"),false);
 assert.ok(run("promptFor('manual').includes('portada.png')"));assert.ok(!run("promptFor('manual').includes('antigua.png')"));
 run("M().approved=true");assert.equal(run("acceptAssetInventory(M(),[a,old])"),false);assert.equal(run("M().approved"),true);
 run("state=normalize(JSON.parse(JSON.stringify(state)))");assert.ok(run("M().assetInventory.includes('portada.png')"));
});

const editorialVM=()=>{
 const cut=script.indexOf('for(const f of [...mFields,...uFields]){$(f).addEventListener');
 const c=vm.createContext({TextEncoder,window:{FP360VISUAL,FP360GRADE:{normalizeBook},FP360PRODUCTION:{normalizeProduction,normalizeAuditRules,normalizeApiLedger,normalizeEdition}},localStorage:{getItem:()=>null},document:{getElementById:()=>({})}});
 vm.runInContext(script.slice(0,cut),c);return (s)=>vm.runInContext(s,c);
};
const fixture={schema:'fp360.editorial.v1',type:'manual',audience:'alumnado',module:'Módulo A',unit:'UT1',title:'Manual de prueba',criteria:[{id:'RA1.a',text:'Identificar recursos.'}],sections:[{title:'Introducción',criteria:['RA1.a'],blocks:[{kind:'paragraph',text:'Texto'},{kind:'list',items:['Uno']},{kind:'table',headers:['A','B'],rows:[['1','2']]},{kind:'callout',title:'Atención',text:'Ejemplo'},{kind:'image',asset:'portada.png',alt:'Portada del módulo',caption:''}]}]};
test('Contrato editorial: todos los tipos de bloque y JSON delimitado',()=>{
 const run=editorialVM();run('const sample='+JSON.stringify(fixture));
 assert.equal(run('validateEditorial(sample).title'),'Manual de prueba');
 const fenced='\x60\x60\x60json\n'+JSON.stringify(fixture)+'\n\x60\x60\x60';
 assert.equal(run('parseEditorial('+JSON.stringify(fenced)+').sections.length'),1);
});
test('Rechaza forma, destinatario, referencias y dimensiones de tabla inválidas',()=>{
 const run=editorialVM();
 const cases=[
 {...fixture,schema:'otro'}, {...fixture,audience:'profesorado'}, {...fixture,extra:true},
 {...fixture,criteria:[...fixture.criteria,...fixture.criteria]},
 {...fixture,sections:[{...fixture.sections[0],criteria:['desconocido']}]},
 {...fixture,sections:[{...fixture.sections[0],blocks:[{kind:'table',headers:['A','B'],rows:[['1']]}]}]},
 {...fixture,sections:[{...fixture.sections[0],blocks:[{kind:'image',asset:'../archivo.png',alt:'A',caption:''}]}]},
 {...fixture,sections:[{...fixture.sections[0],blocks:[{kind:'html',text:'<script>'}]}]},
 {...fixture,sections:[{...fixture.sections[0],blocks:[{kind:'paragraph',text:'x'.repeat(12001)}]}]}
 ];
 for(const item of cases)assert.throws(()=>run('validateEditorial('+JSON.stringify(item)+')'));
});
test('Aislamiento y restauración de documentos por unidad y avisos curriculares',()=>{
 const run=editorialVM();run('const sample='+JSON.stringify(fixture));
 run("M().module='Módulo A'; U().unit='UT1'; U().ce='Identificar recursos.'; U().editorialDocs.push({id:'doc-1',created:'2026-01-01T00:00:00Z',doc:sample})");
 assert.equal(run('edMatches(sample,M(),U())'),true);
 assert.ok(run("edWarnings(sample,M(),U()).some(x=>x.includes('Original gráfico'))"));
 assert.ok(run("editorialContract('manual').includes('fp360.editorial.v1')"));
 run("const oldUnit=U().id; const another=makeUnit({unit:'UT2'}); M().units.push(another); state.uid=another.id");
 assert.equal(run('U().editorialDocs.length'),0);assert.equal(run('edMatches(sample,M(),U())'),false);
 run("state.uid=oldUnit;state=normalize(JSON.parse(JSON.stringify(state)))");
 assert.equal(run('U().editorialDocs.length'),1);assert.equal(run('U().editorialDocs[0].doc.title'),'Manual de prueba');
});

test('Conservación de reglas de coherencia en una biblioteca actualizada y rechazo de reglas incompatibles',()=>{
 const run=editorialVM();
 run("U().auditRules=[{task:'manual',mode:'contains',label:'Fecha',literal:'10/03/2026'}];state=normalize(JSON.parse(JSON.stringify(state)))");
 assert.equal(run("U().auditRules[0].literal"),'10/03/2026');
 run("delete U().auditRules;state=normalize(JSON.parse(JSON.stringify(state)))");assert.equal(run("U().auditRules.length"),0);
 assert.throws(()=>run("U().auditRules=[{task:'unknown',mode:'contains',label:'Fecha',literal:'10/03/2026'}];normalize(JSON.parse(JSON.stringify(state)))"));
});
