// Integration regression for the read-only library preflight. Synthetic data only.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {pilot} from './pilot-fixture.mjs';

const dir=await fs.mkdtemp(path.join(os.tmpdir(),'fp360-preflight-'));
try{
 const {m,u}=pilot();
 const lib={version:1,modules:[m],mid:m.id,uid:u.id};
 const filename=path.join(dir,'library.json');
 async function check(expected,expectedCode){
  const before=JSON.stringify(lib);
  await fs.writeFile(filename,before);
  const p=spawnSync(process.execPath,['audit/library-preflight.mjs',filename],{encoding:'utf8',timeout:120000,maxBuffer:4*1024*1024});
  assert.equal(p.status,expectedCode,p.stderr+'\n'+p.stdout);
  const r=JSON.parse(p.stdout);
  assert.equal(r.status,expected);
  assert.equal(r.modules.length,1);
  assert.equal(await fs.readFile(filename,'utf8'),before,'Preflight modified input');
  return r;
 }
 const blocked=await check('BLOCKED',2);
 assert.equal(blocked.errors,0);
 assert.equal(blocked.modules[0].units[0].tasks.length,13);
 assert.equal(blocked.modules[0].units[0].contextApproved,false);
 delete u.production.choices.portfolio;
 const failed=await check('FAIL',1);
 assert.ok(failed.modules[0].units[0].tasks.find(t=>t.id==='portfolio').error);
 console.log('Library preflight: BLOCKED, FAIL and unchanged input verified.');
}finally{await fs.rm(dir,{recursive:true,force:true})}
