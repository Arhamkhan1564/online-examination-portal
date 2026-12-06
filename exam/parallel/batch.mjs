import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const binary = fileURLToPath(new URL('./grade', import.meta.url));
export const sequential = (qs, rows) => rows.map(a => qs.reduce((s,q,i) => s + (q.type !== 'written' && a[i] === q.key ? q.points : 0),0));
let busy = false;
// One native process at a time; other requests retain a correct sequential path.
export async function gradeBatch(qs, rows) {
  if (busy || rows.length < 2 || !existsSync(binary)) return sequential(qs,rows);
  busy = true;
  try {
    const keys = qs.map(q => q.type === 'written' ? -2 : Number(q.key));
    const lines = [rows.length+' '+qs.length, ...qs.map((q,i)=>keys[i]+' '+(q.type==='written'?0:q.points))];
    for (const a of rows) lines.push(qs.map((q,i)=>typeof a[i]==='string' && /^[0-7]$/.test(a[i]) ? Number(a[i]) : -1).join(' '));
    const output = await new Promise((resolve,reject)=>{
      const child=spawn(binary,[],{env:{...process.env,OMP_NUM_THREADS:process.env.EXAM_THREADS || '4'},stdio:['pipe','pipe','pipe']});
      let data='';
      const timeout=setTimeout(()=>{child.kill();reject(Error('grading timeout'));},10000);
      child.stdout.setEncoding('utf8');
      child.stdout.on('data',s=>{data+=s;if(data.length>rows.length*8+32){child.kill();reject(Error('grading output limit'));}});
      child.stderr.resume();
      child.stdin.on('error',reject);
      child.on('error',e=>{clearTimeout(timeout);reject(e);});
      child.on('close',code=>{clearTimeout(timeout);code===0?resolve(data):reject(Error('grading exit '+code));});
      child.stdin.end(lines.join('\n')+'\n');
    });
    const marks=output.trim().split(/\s+/).map(Number);
    const max=qs.reduce((s,q)=>s+(q.type==='written'?0:q.points),0);
    if(marks.length!==rows.length || marks.some(x=>!Number.isInteger(x)||x<0||x>max)) throw Error('invalid grading output');
    return marks;
  } catch (err) {
    console.warn('ExamDesk native grading fallback:',err.message);
    return sequential(qs,rows);
  } finally {busy=false;}
}
