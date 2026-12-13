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
test('the letters page never shows an empty 相识于',()=>{
  assert.match(source,/c\.meetDate\?'相识于 '/);
});
