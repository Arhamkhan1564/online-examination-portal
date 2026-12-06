import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { gradeBatch, sequential } from './batch.mjs';
const qs=[{type:'choice',key:'1',points:5},{type:'written',points:8},{type:'boolean',key:'0',points:3}];
const rows=Array.from({length:200},(_,i)=>({0:i%2?'1':'0',1:'essay',...(i%3?{2:'0'}:{})}));
test('native kernel matches reference on 200 submissions',()=>{
  const input=['200 3','1 5','-2 0','0 3',...rows.map(a=>a[0]+' -1 '+(a[2]??-1))].join('\n')+'\n';
  const scores=execFileSync(fileURLToPath(new URL('./grade',import.meta.url)),{input,encoding:'utf8'}).trim().split(/\s+/).map(Number);
  assert.deepEqual(scores,sequential(qs,rows));
});
test('adapter preserves scores and handles overlapping batches',async()=>{
  const expected=sequential(qs,rows);
  assert.deepEqual(await Promise.all([gradeBatch(qs,rows),gradeBatch(qs,rows)]),[expected,expected]);
});
