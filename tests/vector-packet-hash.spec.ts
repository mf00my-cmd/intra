import { test, expect } from '@playwright/test';
import { packetInputHash } from '../src/lib/server/vector/checkpoints';

test('packet hash isolates independent sources and includes question', () => {
  const make = (id:string, content:string, question:string) => packetInputHash({
    role:'extract', data:{question,contextIncomplete:false,sources:[{key:id,content}]},
    prompt:'extract',model:'synthetic',endpoint:'http://localhost',output:850,reasoning:'low',
    dependencies:[{source:{kind:'entry',id},stamp:content}]
  });
  const a=make('A','alpha','question 1'), b=make('B','beta','question 1');
  const aAfter=make('A','alpha','question 1'), bAfter=make('B','beta edited','question 1');
  const aQuestion=make('A','alpha','question 2'), bQuestion=make('B','beta edited','question 2');
  console.log(JSON.stringify({test:'packet-hash-ab',a,b,aAfter,bAfter,aQuestion,bQuestion,
    aUnchanged:a===aAfter,bChanged:b!==bAfter,questionChangesBoth:aAfter!==aQuestion&&bAfter!==bQuestion}));
  expect(aAfter).toBe(a);
  expect(bAfter).not.toBe(b);
  expect(aQuestion).not.toBe(aAfter);
  expect(bQuestion).not.toBe(bAfter);
});
