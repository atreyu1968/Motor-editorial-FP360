import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const html=fs.readFileSync(new URL('../frontend/index.html',import.meta.url),'utf8');
const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
test('JavaScript compila',()=>{new vm.Script(script)});
test('Motor de composición y aislamiento',()=>{
 const cut=script.indexOf('for(const f of [...mFields,...uFields]){$(f).addEventListener');
 assert.ok(cut>0);
 const c=vm.createContext({window:{},localStorage:{getItem:()=>null},document:{getElementById:()=>({})}});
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
});

test('Inventario activo y revocación de aprobación',()=>{
 const cut=script.indexOf('for(const f of [...mFields,...uFields]){$(f).addEventListener');
 const c=vm.createContext({window:{},localStorage:{getItem:()=>null},document:{getElementById:()=>({})}});
 vm.runInContext(script.slice(0,cut),c);const run=s=>vm.runInContext(s,c);
 run("M().approved=true; const a={role:'cover',name:'portada.png',version:2,sha256:'abc',active:true}; const old={...a,name:'antigua.png',active:false};");
 assert.ok(run("acceptAssetInventory(M(),[a,old])"));assert.equal(run("M().approved"),false);
 assert.ok(run("promptFor('manual').includes('portada.png')"));assert.ok(!run("promptFor('manual').includes('antigua.png')"));
 run("M().approved=true");assert.equal(run("acceptAssetInventory(M(),[a,old])"),false);assert.equal(run("M().approved"),true);
 run("state=normalize(JSON.parse(JSON.stringify(state)))");assert.ok(run("M().assetInventory.includes('portada.png')"));
});
