// Generic browser lifecycle qualification; no product inputs.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { chromium } from '@playwright/test';

const evidence=resolve('probe-evidence');
await mkdir(evidence,{recursive:true});
const html=`<!doctype html><meta charset="utf-8"><title>Visibility probe</title><button id="sample">Measure</button><output id="result">0</output><script>
const events=[];
let generation=0, count=0;
document.addEventListener('visibilitychange',()=>{
  generation++;count=0;
  events.push({state:document.visibilityState,generation,at:performance.now()});
  document.querySelector('#result').textContent=String(count);
});
document.querySelector('#sample').onclick=()=>{
  if(document.visibilityState!=='visible')return;
  count++;document.querySelector('#result').textContent=String(count);
};
window.observe=()=>({state:document.visibilityState,generation,count,events:[...events]});
</script>`;
const server=createServer((req,res)=>{res.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store'});res.end(html);});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url='http://127.0.0.1:'+server.address().port+'/';
let browser;
const receipt={scope:'generic synthetic browser events only',cycles:[],transitions:[]};
// Poll from the driver, not a requestAnimationFrame in the hidden document.
async function observeState(page,expected,label){
  const started=Date.now();
  let snapshot;
  do{
    snapshot=await page.evaluate(()=>window.observe());
    if(snapshot.state===expected)break;
    await new Promise(resolve=>setTimeout(resolve,100));
  }while(Date.now()-started<10000);
  receipt.transitions.push({label,expected,observed:snapshot,elapsedMs:Date.now()-started});
  assert.equal(snapshot.state,expected,label);
}
try{
  browser=await chromium.launch({headless:false});
  receipt.engine=browser.version();
  const context=await browser.newContext();
  const a=await context.newPage();await a.goto(url);
  const b=await context.newPage();await b.goto('about:blank');
  for(let i=0;i<3;i++){
    await a.bringToFront();
    await observeState(a,'visible','foreground');
    await a.locator('#sample').click();await a.locator('#sample').click();await a.locator('#sample').click();
    const before=await a.evaluate(()=>window.observe());
    assert.equal(before.count,3);
    await b.bringToFront();
    await observeState(a,'hidden','background');
    const hidden=await a.evaluate(()=>window.observe());
    assert.equal(hidden.count,0);
    assert.ok(hidden.generation>before.generation);
    await a.bringToFront();
    await observeState(a,'visible','foreground');
    const restored=await a.evaluate(()=>window.observe());
    assert.ok(restored.generation>hidden.generation);
    assert.equal(restored.count,0);
    await a.locator('#sample').click();
    const after=await a.evaluate(()=>window.observe());
    assert.equal(after.count,1);
    receipt.cycles.push({before,hidden,restored,after});
    // Reset the fixture via actual tab transition before the next cycle.
    await b.bringToFront();
    await observeState(a,'hidden','background');
  }
  await a.bringToFront();
  await observeState(a,'visible','foreground');
  await a.screenshot({path:join(evidence,'foreground.png')});
  await context.close();
}finally{
  await writeFile(join(evidence,'receipt.json'),JSON.stringify(receipt,null,2));
  console.log('PUBLIC_BROWSER_VISIBILITY '+JSON.stringify(receipt));
  await browser?.close();
  await new Promise(r=>server.close(r));
}
