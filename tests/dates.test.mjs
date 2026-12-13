import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../maincode',import.meta.url),'utf8');
const fn=name=>{const i=source.indexOf('function '+name+'(');return source.slice(i,source.indexOf('\n}',i)+2);};

test('dates are written one way everywhere, and broken ones stay readable',()=>{
  const ctx=vm.createContext({});vm.runInContext(fn('fmtDate')+'\n'+fn('dateText'),ctx);
  assert.equal(ctx.dateText('2026-12-08'),'2026 年 12 月 8 日');
  assert.equal(ctx.dateText(''),'');assert.equal(ctx.dateText('很久以前'),'很久以前');
  assert.doesNotMatch(source,/<(span|small|time)[^>]*>'\+esc\((d|m|item)\.date\)/);
});
test('a letter shows its day and hour, and an old letter with only a day gets no made-up hour',()=>{
  const ctx=vm.createContext({});vm.runInContext(['fmtDate','dateText','letterTime'].map(fn).join('\n'),ctx);
  assert.equal(ctx.letterTime('2026-10-05'),'2026 年 10 月 5 日');
  assert.match(ctx.letterTime('2026-12-11T12:00:00Z'),/^2026 年 12 月 1\d 日 \d\d:\d\d$/);
  assert.equal(ctx.letterTime('不知道'),'');
});
