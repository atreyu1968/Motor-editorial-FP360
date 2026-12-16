import test from 'node:test';
import assert from 'node:assert/strict';
import {pilot} from '../audit/pilot-fixture.mjs';
import {simulateLibraryGrades} from '../audit/grade-library.mjs';

test('Auditoría de biblioteca: cinco alumnos, recuperación y ausencia de evidencia',()=>{
 const {m,u}=pilot(),lib={version:1,modules:[m],mid:m.id,uid:u.id};
 const before=JSON.stringify(lib),r=simulateLibraryGrades(lib),g=r.modules[0].grades;
 assert.equal(r.status,'PASS');assert.equal(g.length,5);assert.equal(g[0].after.percent,100);
 assert.equal(g[1].after.percent,85);assert.equal(g[2].before.percent,65);assert.equal(g[2].before.passedCE,1);
 assert.equal(g[2].after.percent,85);assert.equal(g[2].after.passedCE,2);assert.equal(g[3].after.percent,0);
 assert.equal(g[4].after.percent,null);assert.ok(g[4].after.pending);
 assert.equal(r.modules[0].records,10);
 assert.equal(JSON.stringify(lib),before);
 delete u.production.choices.exam;
 assert.throws(()=>simulateLibraryGrades(lib),/maestro exam/);
});
